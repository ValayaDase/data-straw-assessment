import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getAuthorizedUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { Assignment, AuditLog, Availability, Employee, SchedulingConflict } from "@/models";
import { readWorkspace, writeWorkspaceAction } from "@/services/workspace-service";
import { generateRoster, validateRoster } from "@/scheduler";

const inputSchema = z.object({
  conflictId: z.string().optional(),
  entryId: z.string().optional(),
  employeeId: z.string().min(1),
  reason: z.string().trim().min(5).max(500),
});

function getKey(conflict) {
  return [conflict.type, conflict.date || "", conflict.employeeId || "", conflict.brandId || "", conflict.processId || ""].join("|");
}

function getMagnitude(conflict) {
  if (conflict.type === "Double booking") return Number(conflict.description.match(/has (\d+) assignments/)?.[1] || 0);
  if (conflict.type === "Maximum workload violation") return Number(conflict.description.match(/scheduled (\d+) days/)?.[1] || 0);
  return 0;
}

async function isEligible(workspace, employee, target, entries, targetEntryId) {
  if (!employee || employee.status !== "Active" || !employee.skills.includes(target.processId)) return false;
  const brand = workspace.brands.find((item) => item.id === target.brandId);
  const rule = workspace.workingRules.find((item) => item.brandId === target.brandId);
  const targetDate = new Date(`${target.date}T12:00:00`);
  const holiday = workspace.publicHolidays.find((item) => item.date === target.date);
  const processRule = rule?.processRules?.find((item) => item.processId === target.processId);
  if (!brand || !brand.processes.includes(target.processId) || !rule || Number.isNaN(targetDate.getTime())) return false;
  if (!workspace.processes.some((item) => item.id === target.processId && item.active !== false)) return false;
  if (holiday && brand.calendar !== "365 days") return false;
  if (!rule.workingDays.includes(targetDate.getDay()) || (processRule && !processRule.workingDays.includes(targetDate.getDay()))) return false;
  const assignment = workspace.assignments.find((item) => item.employeeId === employee.id && item.brandId === target.brandId && item.active && item.processIds.includes(target.processId));
  const brandPodIds = brand.podIds?.length ? brand.podIds : brand.podId ? [brand.podId] : [];
  const linkedToBrand = employee.brandIds?.includes(target.brandId) || brandPodIds.includes(employee.podId);
  if (!assignment && !linkedToBrand) return false;
  const day = targetDate.getDay();
  if (employee.weeklyOff === day) return false;
  if (entries.some((item) => item.id !== targetEntryId && item.employeeId === employee.id && item.date === target.date)) return false;
  if (workspace.leaveRequests.some((item) => item.employeeId === employee.id && item.status === "Approved" && target.date >= item.startDate && target.date <= item.endDate)) return false;
  if ((await Availability.exists({ employeeId: employee.id, date: target.date, status: { $ne: "Available" } }))) return false;
  const weekDate = new Date(`${target.date}T12:00:00`);
  weekDate.setDate(weekDate.getDate() - weekDate.getDay());
  const weekKey = weekDate.toISOString().slice(0, 10);
  const workedDays = new Set(entries.filter((item) => item.id !== targetEntryId && item.employeeId === employee.id).map((item) => item.date).filter((date) => {
    const scheduled = new Date(`${date}T12:00:00`);
    scheduled.setDate(scheduled.getDate() - scheduled.getDay());
    return scheduled.toISOString().slice(0, 10) === weekKey;
  }));
  return workedDays.size < employee.maxDaysPerWeek;
}

export async function POST(request) {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before resolving conflicts." }, { status: 503 });
  }
  const user = await getAuthorizedUser(["Operations Manager"]);
  if (!user) return Response.json({ error: "Only an Operations Manager can approve and apply roster conflict resolutions." }, { status: 403 });
  if (!(await checkRateLimit(`conflict-resolution:${user.id}`, 30, 60))) return Response.json({ error: "Too many conflict updates. Try again shortly." }, { status: 429 });

  let input;
  try { input = inputSchema.parse(await request.json()); }
  catch { return Response.json({ error: "Choose an eligible employee and enter a reason of at least five characters." }, { status: 400 }); }

  try {
    const { data } = await readWorkspace();
    const roster = data.roster;
    if (!roster.id || roster.status === "Not generated") return Response.json({ error: "Generate a roster before resolving conflicts." }, { status: 400 });
    const before = validateRoster(roster, data);
    const targetConflict = input.conflictId ? before.conflicts.find((item) => item.id === input.conflictId) : null;
    if (input.conflictId && !targetConflict) return Response.json({ error: "That conflict is no longer open. Refresh the page and review the latest roster." }, { status: 409 });
    if (targetConflict && targetConflict.severity !== "Hard Constraint") return Response.json({ error: "Only hard roster conflicts can be resolved with an assignment change." }, { status: 400 });

    const targetEntry = input.entryId ? roster.entries.find((item) => item.id === input.entryId) : targetConflict?.relatedEntryIds?.length ? roster.entries.find((item) => item.id === targetConflict.relatedEntryIds[0]) : null;
    const isGap = targetConflict?.type === "Coverage gap";
    let target;
    if (isGap) {
      target = { date: targetConflict.date, brandId: targetConflict.brandId, processId: targetConflict.processId };
    } else if (targetEntry) {
      target = { date: targetEntry.date, brandId: targetEntry.brandId, processId: targetEntry.processId };
    } else {
      return Response.json({ error: "Select an affected roster assignment to change." }, { status: 400 });
    }

    const employee = await Employee.findOne({ id: input.employeeId }).lean();
    if (!(await isEligible(data, employee, target, roster.entries, isGap ? undefined : targetEntry.id))) {
      return Response.json({ error: "This employee is not eligible on that date or would create another scheduling conflict." }, { status: 409 });
    }

    const priorAssignment = data.assignments.find((item) => item.employeeId === employee.id && item.brandId === target.brandId);
    const processIds = [...new Set([...(priorAssignment?.processIds || []), target.processId])];
    const proposedAssignment = {
      id: priorAssignment?.id || `assignment-${randomUUID()}`,
      employeeId: employee.id,
      brandId: target.brandId,
      processIds,
      active: true,
    };
    const proposedData = {
      ...data,
      assignments: [...data.assignments.filter((item) => item.id !== priorAssignment?.id), proposedAssignment],
      employees: data.employees.map((item) => item.id === employee.id
        ? { ...item, brandIds: [...new Set([...(item.brandIds || []), target.brandId])] }
        : item),
    };

    const isPublished = roster.status === "Published";
    const entryIds = new Map(isPublished ? roster.entries.map((item) => [item.id, `draft-entry-${randomUUID()}`]) : []);
    let entries;
    if (isGap) {
      const approvedEntry = { id: `manual-${randomUUID()}`, ...target, employeeId: employee.id, source: "Manual" };
      const preservedEntries = roster.entries
        .filter((item) => item.brandId !== target.brandId)
        .map((item) => ({ ...item, id: entryIds.get(item.id) || item.id }));
      preservedEntries.push(approvedEntry);
      const replanned = generateRoster(proposedData, roster.year, roster.month, {
        preservedEntries,
        affected: { brandIds: [target.brandId] },
      }).roster;
      entries = replanned.entries;
    } else {
      entries = roster.entries.map((entry) => entry.id === targetEntry.id
        ? { ...entry, id: entryIds.get(entry.id) || entry.id, employeeId: employee.id, source: "Manual" }
        : { ...entry, id: entryIds.get(entry.id) || entry.id });
    }
    const nextRoster = { ...roster, id: roster.status === "Published" ? `${roster.id}-draft` : roster.id, generatedAt: new Date().toISOString(), status: "Draft", entries };
    const after = validateRoster(nextRoster, proposedData);
    const previousHard = new Set(before.conflicts.filter((item) => item.severity === "Hard Constraint").map(getKey));
    const introduced = after.conflicts.find((item) => item.severity === "Hard Constraint" && !previousHard.has(getKey(item)));
    if (introduced) return Response.json({ error: `This change would create a new hard conflict: ${introduced.description}` }, { status: 409 });
    for (const gap of after.gaps) {
      const priorGap = before.gaps.find((item) => item.date === gap.date && item.brandId === gap.brandId && item.processId === gap.processId);
      if (gap.missing > (priorGap?.missing || 0)) return Response.json({ error: "This change would make another coverage gap worse." }, { status: 409 });
    }

    if (targetConflict) {
      if (isGap) {
        const oldGap = before.gaps.find((item) => item.date === target.date && item.brandId === target.brandId && item.processId === target.processId);
        const newGap = after.gaps.find((item) => item.date === target.date && item.brandId === target.brandId && item.processId === target.processId);
        if ((newGap?.missing || 0) >= (oldGap?.missing || 1)) return Response.json({ error: "The change did not reduce this coverage gap." }, { status: 409 });
      } else {
        const remaining = after.conflicts.find((item) => getKey(item) === getKey(targetConflict));
        if (remaining && (!getMagnitude(targetConflict) || getMagnitude(remaining) >= getMagnitude(targetConflict))) {
          return Response.json({ error: "This change did not reduce the selected conflict." }, { status: 409 });
        }
      }
    }

    await Assignment.updateOne(
      { employeeId: employee.id, brandId: target.brandId },
      { $set: { processIds, active: true }, $setOnInsert: { id: proposedAssignment.id } },
      { upsert: true, runValidators: true },
    );
    await Employee.updateOne({ id: employee.id }, { $addToSet: { brandIds: target.brandId } });
    await writeWorkspaceAction("roster.save", nextRoster, user);
    const conflictStillOpen = targetConflict && after.conflicts.some((item) => getKey(item) === getKey(targetConflict));
    if (targetConflict && !conflictStillOpen) {
      await SchedulingConflict.updateOne({ id: targetConflict.id }, { $set: { resolutionStatus: "Resolved", resolved: true, resolvedBy: user.name, resolutionReason: input.reason, resolvedAt: new Date() } });
    }
    await AuditLog.create({
      id: `audit-override-${randomUUID()}`,
      actorId: user.id,
      user: user.name,
      action: "Roster conflict resolved with approved assignment",
      detail: `${targetConflict?.type || "Roster assignment change"} · ${target.date} · ${employee.name} · ${target.brandId} · ${target.processId} · Reason: ${input.reason}`,
      createdAt: new Date(),
    });
    return Response.json({ ok: true, validation: after });
  } catch (error) {
    console.error("Conflict resolution failed:", error);
    return Response.json({ error: error.message || "The conflict could not be resolved." }, { status: 503 });
  }
}
