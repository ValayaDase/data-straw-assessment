import { z } from "zod";
import { getAuthorizedUser } from "@/lib/auth";
import { readWorkspace, scopeWorkspaceData, writeWorkspaceAction } from "@/services/workspace-service";
import { checkRateLimit } from "@/lib/rate-limit";
import { checkLeaveCoverage } from "@/scheduler";

const rosterSchema = z.object({
  id: z.string(), year: z.number().int().min(2020).max(2100), month: z.number().int().min(0).max(11),
  status: z.enum(["Draft", "Published"]), generatedAt: z.string(),
  coverageNeeds: z.array(z.object({ date: z.string(), brandId: z.string(), processId: z.string(), minimumStaff: z.number() })).max(20000),
  entries: z.array(z.object({ id: z.string(), date: z.string(), employeeId: z.string(), brandId: z.string(), processId: z.string(), source: z.string() })).max(20000),
});

const requestSchema = z.object({
  action: z.enum(["employee.update", "employee.preferences.update", "assignment.create", "leave.update", "leave.create", "conflict.report", "conflict.resolve", "rule.update", "roster.save", "audit.create", "brand.create", "availability.create", "holiday.create", "pod.create", "process.create"]),
  payload: z.unknown(),
});

const podSchema = z.object({ id: z.string().min(1), name: z.string().trim().min(2).max(100), lead: z.string().trim().max(120).optional() });
const processSchema = z.object({ id: z.string().min(1), name: z.string().trim().min(2).max(100), shortName: z.string().trim().min(1).max(8), color: z.string().trim().min(1).max(30) });

function parsePayload(action, value) {
  if (action === "employee.update") return z.object({ id: z.string().min(1), changes: z.object({ weeklyOff: z.number().int().min(0).max(6) }) }).parse(value);
  if (action === "employee.preferences.update") return z.object({ id: z.string().min(1), changes: z.object({ weeklyOff: z.number().int().min(0).max(6).optional(), preferredDaysOff: z.array(z.number().int().min(0).max(6)).max(7).optional(), maxDaysPerWeek: z.number().int().min(1).max(7).optional() }).refine((changes) => Object.keys(changes).length > 0) }).parse(value);
  if (action === "assignment.create") return z.object({ id: z.string(), employeeId: z.string(), brandId: z.string(), processIds: z.array(z.string()).min(1), active: z.boolean() }).parse(value);
  if (action === "leave.update") return z.object({ id: z.string(), status: z.enum(["Approved", "Rejected"]) }).parse(value);
  if (action === "leave.create") return z.object({ id: z.string(), employeeId: z.string(), startDate: z.string().date(), endDate: z.string().date(), status: z.literal("Pending"), type: z.string().trim().min(1).max(80) }).parse(value);
  if (action === "conflict.report") return z.object({ id: z.string().min(1), employeeId: z.string().min(1), date: z.string().date(), detail: z.string().trim().min(5).max(500) }).parse(value);
  if (action === "conflict.resolve") return z.object({ id: z.string().min(1) }).parse(value);
  if (action === "rule.update") return z.object({ brandId: z.string().min(1), changes: z.object({ minimumStaff: z.number().int().min(1).max(100).optional(), workingDays: z.array(z.number().int().min(0).max(6)).max(7).optional(), processRules: z.array(z.object({ processId: z.string().min(1), workingDays: z.array(z.number().int().min(0).max(6)).max(7), minimumStaff: z.number().int().min(1).max(100) })).max(100).optional() }).refine((changes) => Object.keys(changes).length > 0) }).parse(value);
  if (action === "roster.save") return rosterSchema.parse(value);
  if (action === "audit.create") return z.object({ id: z.string(), action: z.string().trim().min(1).max(160), detail: z.string().max(500) }).parse(value);
  if (action === "brand.create") return z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(100), initials: z.string().max(4), color: z.enum(["rose", "orange", "violet", "blue", "green", "amber", "cyan", "pink"]), podId: z.string().optional(), podIds: z.array(z.string().min(1)).min(1).max(20), calendar: z.enum(["Weekdays", "No Sundays", "365 days", "Custom"]), processes: z.array(z.string().min(1)).min(1), coverage: z.number().int().min(1).max(100) }).parse(value);
  if (action === "availability.create") return z.object({ id: z.string(), employeeId: z.string(), date: z.string().date(), status: z.enum(["Unavailable", "Comp-off"]), note: z.string().max(300) }).parse(value);
  if (action === "holiday.create") return z.object({ id: z.string(), date: z.string().date(), name: z.string().trim().min(1).max(120), region: z.string().trim().min(1).max(100) }).parse(value);
  if (action === "pod.create") return podSchema.parse(value);
  if (action === "process.create") return processSchema.extend({ color: z.enum(["green", "blue", "violet", "amber", "cyan", "rose", "orange", "pink"]) }).parse(value);
  return null;
}

export async function GET() {
  if (!process.env.MONGODB_URI) return Response.json({ error: "Missing required server setting: MONGODB_URI." }, { status: 503 });
  if (!process.env.AUTH_SECRET) return Response.json({ error: "Missing required server setting: AUTH_SECRET." }, { status: 503 });
  if (!process.env.NEXTAUTH_URL) return Response.json({ error: "Missing required server setting: NEXTAUTH_URL." }, { status: 503 });
  const user = await getAuthorizedUser(["Super Admin", "Operations Manager", "Pod Lead", "Employee"]);
  if (!user) return Response.json({ error: "Sign in to view workspace data." }, { status: 401 });
  try {
    const result = await readWorkspace();
    result.data = scopeWorkspaceData(result.data, user);
    return Response.json(result);
  } catch (error) {
    return Response.json({ error: error.message || "Workspace data is temporarily unavailable." }, { status: 503 });
  }
}

export async function POST(request) {
  if (!process.env.MONGODB_URI) return Response.json({ error: "Missing required server setting: MONGODB_URI." }, { status: 503 });
  if (!process.env.AUTH_SECRET) return Response.json({ error: "Missing required server setting: AUTH_SECRET." }, { status: 503 });
  if (!process.env.NEXTAUTH_URL) return Response.json({ error: "Missing required server setting: NEXTAUTH_URL." }, { status: 503 });
  let actionRequest;
  try {
    actionRequest = requestSchema.parse(await request.json());
  } catch {
    return Response.json({ error: "The workspace update was not valid." }, { status: 400 });
  }

  const leaveDecision = actionRequest.action === "leave.update";
  const leaveRequest = actionRequest.action === "leave.create";
  const conflictReport = actionRequest.action === "conflict.report";
  const conflictResolve = actionRequest.action === "conflict.resolve";
  const employeeUpdate = actionRequest.action === "employee.update";
  const employeePreferencesUpdate = actionRequest.action === "employee.preferences.update";
  const adminCatalogChange = ["brand.create", "process.create", "pod.create"].includes(actionRequest.action);
  const allowedRoles = leaveRequest
    ? ["Employee"]
    : conflictReport
      ? ["Pod Lead"]
      : conflictResolve
        ? ["Super Admin", "Operations Manager"]
    : employeePreferencesUpdate
      ? ["Employee"]
    : leaveDecision || adminCatalogChange
      ? ["Super Admin"]
      : employeeUpdate
        ? ["Super Admin", "Operations Manager", "Pod Lead"]
        : ["Super Admin", "Operations Manager"];
  const user = await getAuthorizedUser(allowedRoles);
  if (!user) return Response.json({ error: "You don’t have permission to make this change." }, { status: 403 });
  if (!(await checkRateLimit(`workspace:${user.id}`, 60, 60))) {
    return Response.json({ error: "Too many workspace updates. Try again shortly." }, { status: 429 });
  }

  try {
    let payload = parsePayload(actionRequest.action, actionRequest.payload);
    if (leaveRequest && payload.employeeId !== user.employeeId) {
      return Response.json({ error: "You can only request leave for your own employee account." }, { status: 403 });
    }
    if (employeePreferencesUpdate && payload.id !== user.employeeId) {
      return Response.json({ error: "You can only update your own availability preferences." }, { status: 403 });
    }
    if (conflictReport && user.role !== "Pod Lead") return Response.json({ error: "Only a Pod Lead can report a team conflict." }, { status: 403 });
    if (conflictReport) {
      const workspace = await readWorkspace();
      const employee = workspace.data.employees.find((item) => item.id === payload.employeeId);
      if (!employee || employee.podId !== user.podId) return Response.json({ error: "Choose an employee from your assigned pod." }, { status: 403 });
    }
    if (actionRequest.action === "rule.update" && payload.changes.processRules) {
      const workspace = await readWorkspace();
      const brand = workspace.data.brands.find((item) => item.id === payload.brandId);
      const processIds = payload.changes.processRules.map((item) => item.processId);
      if (!brand || processIds.some((processId) => !brand.processes.includes(processId)) || new Set(processIds).size !== processIds.length) {
        return Response.json({ error: "Process rules must use unique processes assigned to this brand." }, { status: 400 });
      }
    }
    if (leaveRequest && payload.endDate < payload.startDate) {
      return Response.json({ error: "The leave end date must be after the start date." }, { status: 400 });
    }
    if (leaveRequest) {
      const workspace = await readWorkspace();
      const coverage = checkLeaveCoverage(workspace.data, payload.employeeId, payload.startDate, payload.endDate);
      if (!coverage.covered) {
        const firstGap = coverage.uncovered[0];
        const brand = workspace.data.brands.find((item) => item.id === firstGap.brandId)?.name || "the assigned brand";
        const process = workspace.data.processes.find((item) => item.id === firstGap.processId)?.name || "the assigned process";
        const decisionReason = `Automatically declined: no safe replacement is available for ${brand} · ${process} on ${firstGap.date}.`;
        payload = { ...payload, status: "Rejected", decisionBy: "System", decisionReason };
      }
    }
    if (leaveDecision && payload.status === "Approved") {
      const workspace = await readWorkspace();
      const leave = workspace.data.leaveRequests.find((item) => item.id === payload.id);
      if (!leave || leave.status !== "Pending") return Response.json({ error: "This request is no longer pending review." }, { status: 409 });
      const coverage = checkLeaveCoverage(workspace.data, leave.employeeId, leave.startDate, leave.endDate);
      if (!coverage.covered) {
        const firstGap = coverage.uncovered[0];
        const brand = workspace.data.brands.find((item) => item.id === firstGap.brandId)?.name || "the assigned brand";
        const process = workspace.data.processes.find((item) => item.id === firstGap.processId)?.name || "the assigned process";
        return Response.json({ error: `Cannot approve this leave yet. No safe replacement is available for ${brand} · ${process} on ${firstGap.date}.` }, { status: 409 });
      }
    }
    if (leaveDecision && user.role === "Pod Lead") {
      return Response.json({ error: "Only a Super Admin can approve or reject leave requests." }, { status: 403 });
    }
    if (employeeUpdate && user.role === "Pod Lead") {
      const workspace = await readWorkspace();
      const employee = workspace.data.employees.find((item) => item.id === payload.id);
      if (!employee || employee.podId !== user.podId) {
        return Response.json({ error: "You can only update employee schedules in your pod." }, { status: 403 });
      }
    }
    if (actionRequest.action === "roster.save") {
      if (payload.status !== "Published") return Response.json({ error: "Draft roster changes must use the validated conflict resolution flow." }, { status: 400 });
      const workspace = await readWorkspace();
      const current = workspace.data.roster;
      const entryKey = (entry) => `${entry.id}|${entry.date}|${entry.employeeId}|${entry.brandId}|${entry.processId}`;
      const currentEntries = current.entries.map(entryKey).sort().join("\n");
      const requestedEntries = payload.entries.map(entryKey).sort().join("\n");
      if (payload.id !== current.id || payload.status === current.status || currentEntries !== requestedEntries) {
        return Response.json({ error: "Publish the latest unchanged draft. Make assignment changes through conflict resolution first." }, { status: 409 });
      }
    }
    const result = await writeWorkspaceAction(actionRequest.action, payload, user);
    return Response.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof z.ZodError) return Response.json({ error: "The workspace update did not pass validation." }, { status: 400 });
    if (error.message === "BRAND_NAME_EXISTS" || (error.code === 11000 && actionRequest.action === "brand.create" && error.keyPattern?.name)) {
      return Response.json({ error: "A brand with this name already exists. Choose a different brand name." }, { status: 409 });
    }
    if (error.code === 11000) return Response.json({ error: "A record with that name or email already exists." }, { status: 409 });
    if (error.message === "EMPLOYEE_NOT_FOUND" || error.message === "LEAVE_NOT_FOUND" || error.message === "BRAND_NOT_FOUND" || error.message === "WORKING_RULE_NOT_FOUND" || error.message === "CONFLICT_NOT_FOUND") return Response.json({ error: "The requested workspace record no longer exists." }, { status: 404 });
    if (error.message === "ROSTER_INVALID") return Response.json({ error: "This roster has unresolved hard conflicts or coverage gaps." }, { status: 409 });
    if (error.message === "ASSIGNMENT_NOT_ELIGIBLE") return Response.json({ error: "That employee is not eligible for the selected brand and process." }, { status: 400 });
    if (error.message === "PROCESS_RULES_INVALID") return Response.json({ error: "Process scheduling rules must match the selected brand’s processes." }, { status: 400 });
    if (error.message === "WORKFORCE_REFERENCE_NOT_FOUND" || error.message === "BRAND_REFERENCE_NOT_FOUND") return Response.json({ error: "Select an existing pod and process before saving this record." }, { status: 400 });
    return Response.json({ error: error.message || "The workspace could not save that change." }, { status: 503 });
  }
}
