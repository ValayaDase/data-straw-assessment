import { z } from "zod";
import { randomUUID } from "node:crypto";
import { getAuthorizedUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { generateRoster } from "@/scheduler";
import { readWorkspace, writeWorkspaceAction } from "@/services/workspace-service";

const requestSchema = z.object({
  year: z.number().int().min(2020).max(2100),
  month: z.number().int().min(0).max(11),
});

export async function POST(request) {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before generating rosters." }, { status: 503 });
  }
  const user = await getAuthorizedUser(["Super Admin", "Operations Manager"]);
  if (!user) return Response.json({ error: "Sign in with an operations role to generate a roster." }, { status: 401 });
  if (!(await checkRateLimit(`roster:${user.id}`, 10, 60))) {
    return Response.json({ error: "Too many roster drafts were requested. Try again in a minute." }, { status: 429 });
  }

  let input;
  try {
    input = requestSchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Choose a valid month and year." }, { status: 400 });
  }

  try {
    const workspace = (await readWorkspace()).data;
    if (!workspace.employees.length || !workspace.brands.length || !workspace.processes.length || !workspace.assignments.length) {
      return Response.json({ error: "Create at least one pod, process, brand, employee, and assignment before generating a roster." }, { status: 400 });
    }
    const result = generateRoster(workspace, input.year, input.month);
    if (workspace.roster?.status === "Published") {
      result.roster.id = `${workspace.roster.id}-draft`;
      result.roster.entries = result.roster.entries.map((entry) => ({ ...entry, id: `draft-entry-${randomUUID()}` }));
    }
    await writeWorkspaceAction("roster.save", result.roster, user);
    return Response.json(result);
  } catch (error) {
    return Response.json({ error: error.message || "The roster could not be generated. Check the business rules and try again." }, { status: 503 });
  }
}
