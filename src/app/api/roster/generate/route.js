import { z } from "zod";
import { randomUUID } from "node:crypto";
import { getAuthorizedUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { generateRoster } from "@/scheduler";
import { Assignment, AuditLog, Employee } from "@/models";
import { readWorkspace, writeWorkspaceAction } from "@/services/workspace-service";

const requestSchema = z.object({
  year: z.number().int().min(2020).max(2100),
  month: z.number().int().min(0).max(11),
  mode: z.enum(["generate", "replan"]).optional().default("generate"),
});

export async function POST(request) {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before generating rosters." }, { status: 503 });
  }
  let input;
  try {
    input = requestSchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Choose a valid month and year." }, { status: 400 });
  }
  const user = await getAuthorizedUser(input.mode === "replan" ? ["Operations Manager"] : ["Super Admin", "Operations Manager"]);
  if (!user) return Response.json({ error: input.mode === "replan" ? "Only an Operations Manager can approve a full schedule replan." : "Sign in with an operations role to generate a roster." }, { status: 403 });
  if (!(await checkRateLimit(`roster:${user.id}`, 10, 60))) {
    return Response.json({ error: "Too many roster drafts were requested. Try again in a minute." }, { status: 429 });
  }

  try {
    const workspace = (await readWorkspace()).data;
    let linkedAssignments = 0;
    if (input.mode === "replan") {
      for (const brand of workspace.brands.filter((item) => item.active !== false)) {
        const brandPodIds = brand.podIds?.length ? brand.podIds : brand.podId ? [brand.podId] : [];
        for (const employee of workspace.employees.filter((person) => person.status === "Active"
          && (person.brandIds?.includes(brand.id) || brandPodIds.includes(person.podId)))) {
          const processIds = brand.processes.filter((processId) => employee.skills.includes(processId)
            && workspace.processes.some((process) => process.id === processId && process.active !== false));
          if (!processIds.length) continue;
          const current = workspace.assignments.find((item) => item.employeeId === employee.id && item.brandId === brand.id);
          const nextProcessIds = [...new Set([...(current?.processIds || []), ...processIds])];
          const changed = !current || current.active === false || processIds.some((processId) => !current.processIds.includes(processId));
          if (!changed) continue;
          await Assignment.updateOne(
            { employeeId: employee.id, brandId: brand.id },
            { $set: { processIds: nextProcessIds, active: true }, $setOnInsert: { id: `assignment-${randomUUID()}` } },
            { upsert: true, runValidators: true },
          );
          await Employee.updateOne({ id: employee.id }, { $addToSet: { brandIds: brand.id } });
          workspace.assignments = workspace.assignments.filter((item) => item.id !== current?.id);
          workspace.assignments.push({ id: current?.id || `assignment-${employee.id}-${brand.id}`, employeeId: employee.id, brandId: brand.id, processIds: nextProcessIds, active: true });
          employee.brandIds = [...new Set([...(employee.brandIds || []), brand.id])];
          linkedAssignments += 1;
        }
      }
      if (linkedAssignments) {
        await AuditLog.create({
          id: `audit-replan-${randomUUID()}`,
          actorId: user.id,
          user: user.name,
          action: "Eligible workforce linked for approved schedule replan",
          detail: `${linkedAssignments} employee-brand assignment(s) checked for ${input.year}-${String(input.month + 1).padStart(2, "0")}`,
          createdAt: new Date(),
        });
      }
    }
    if (!workspace.brands.length || !workspace.processes.length
      || (input.mode === "generate" && (!workspace.employees.length || !workspace.assignments.length))) {
      return Response.json({ error: "Create at least one pod, process, brand, employee, and assignment before generating a roster." }, { status: 400 });
    }
    const result = generateRoster(workspace, input.year, input.month);
    if (workspace.roster?.status === "Published") {
      result.roster.id = `${workspace.roster.id}-draft`;
      result.roster.entries = result.roster.entries.map((entry) => ({ ...entry, id: `draft-entry-${randomUUID()}` }));
    }
    await writeWorkspaceAction("roster.save", result.roster, user);
    return Response.json({ ...result, ...(input.mode === "replan" ? { linkedAssignments } : {}) });
  } catch (error) {
    return Response.json({ error: error.message || "The roster could not be generated. Check the business rules and try again." }, { status: 503 });
  }
}
