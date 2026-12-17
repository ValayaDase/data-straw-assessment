import connectToDatabase from "@/lib/mongodb";
import {
  Assignment, AuditLog, Availability, Brand, Employee, Leave, Pod,
  Process, PublicHoliday, Roster, RosterEntry, SchedulingConflict, WorkingRule, AutomationJob, Notification,
} from "@/models";
import { createEmptyWorkspace } from "@/lib/workspace-defaults";
import { generateRoster, regenerateRosterPart, validateRoster } from "@/scheduler";

function clean(item) {
  if (!item) return item;
  const { _id, __v, ...data } = item;
  return data;
}

async function list(Model) {
  const documents = await Model.find({}).lean();
  return documents.map(clean);
}

export async function readWorkspace() {
  await connectToDatabase();

  const [employees, brands, processes, pods, assignments, workingRules, leaveRequests, availability, publicHolidays, notifications, latestRoster, auditDocuments, schedulingConflicts] = await Promise.all([
    list(Employee), list(Brand), list(Process), list(Pod), list(Assignment), list(WorkingRule),
    list(Leave), list(Availability), list(PublicHoliday), list(Notification), Roster.findOne({}).sort({ year: -1, month: -1, generatedAt: -1 }).lean(), AuditLog.find({}).sort({ createdAt: -1 }).lean(), list(SchedulingConflict),
  ]);

  let roster = clean(latestRoster);
  if (roster) {
    roster.entries = (await RosterEntry.find({ rosterId: roster.id }).sort({ date: 1 }).lean()).map(clean);
  } else {
    roster = createEmptyWorkspace().roster;
  }

  return {
    data: {
      employees, brands, processes, pods, assignments, workingRules,
      leaveRequests, availability, publicHolidays, notifications,
      auditLogs: auditDocuments.map(clean).map((item) => ({ ...item, time: item.createdAt ? new Date(item.createdAt).toLocaleString() : item.time })),
      schedulingConflicts,
      roster,
    },
  };
}

export function scopeWorkspaceData(data, user) {
  if (user.role === "Employee") {
    const employee = data.employees.find((item) => item.id === user.employeeId);
    if (!employee) return { ...data, employees: [], assignments: [], leaveRequests: [], availability: [], auditLogs: [], roster: { ...data.roster, entries: [], coverageNeeds: [] } };
    const brandIds = employee.brandIds;
    const processes = data.processes.filter((process) => employee.skills.includes(process.id));
    return {
      ...data,
      employees: [employee],
      brands: data.brands.filter((brand) => brandIds.includes(brand.id)),
      processes,
      pods: data.pods.filter((pod) => pod.id === employee.podId),
      assignments: data.assignments.filter((item) => item.employeeId === employee.id),
      workingRules: data.workingRules.filter((item) => brandIds.includes(item.brandId)),
      leaveRequests: data.leaveRequests.filter((item) => item.employeeId === employee.id),
      availability: data.availability.filter((item) => item.employeeId === employee.id),
      notifications: data.notifications.filter((item) => item.userId === user.id),
      auditLogs: [],
      schedulingConflicts: [],
      roster: { ...data.roster, entries: data.roster.entries.filter((item) => item.employeeId === employee.id), coverageNeeds: [] },
    };
  }

  if (user.role === "Pod Lead") {
    const employees = data.employees.filter((item) => item.podId === user.podId);
    const employeeIds = employees.map((item) => item.id);
    const brands = data.brands.filter((item) => (item.podIds || [item.podId]).includes(user.podId));
    const brandIds = brands.map((item) => item.id);
    const processIds = [...new Set(brands.flatMap((brand) => brand.processes))];
    return {
      ...data,
      employees,
      brands,
      processes: data.processes.filter((item) => processIds.includes(item.id)),
      pods: data.pods.filter((item) => item.id === user.podId),
      assignments: data.assignments.filter((item) => employeeIds.includes(item.employeeId) && brandIds.includes(item.brandId)),
      workingRules: data.workingRules.filter((item) => brandIds.includes(item.brandId)),
      leaveRequests: data.leaveRequests.filter((item) => employeeIds.includes(item.employeeId)),
      schedulingConflicts: data.schedulingConflicts.filter((item) => item.employeeId ? employeeIds.includes(item.employeeId) : brandIds.includes(item.brandId)),
      availability: data.availability.filter((item) => employeeIds.includes(item.employeeId)),
      notifications: data.notifications.filter((item) => item.userId === user.id || item.podId === user.podId),
      auditLogs: data.auditLogs.filter((item) => item.actorId === user.id),
      roster: {
        ...data.roster,
        entries: data.roster.entries.filter((item) => brandIds.includes(item.brandId) && employeeIds.includes(item.employeeId)),
        coverageNeeds: (data.roster.coverageNeeds || []).filter((item) => brandIds.includes(item.brandId)),
      },
    };
  }

  return data;
}

async function upsert(Model, query, values) {
  await Model.updateOne(query, { $set: values }, { upsert: true, runValidators: true });
}

async function saveRoster(roster, data) {
  const { entries, ...rosterDocument } = roster;
  const validation = validateRoster(roster, data);
  if (roster.status === "Published" && !validation.valid) throw new Error("ROSTER_INVALID");

  const activeRoster = await Roster.findOne({}).sort({ year: -1, month: -1, generatedAt: -1 }).select("id").lean();
  if (activeRoster && activeRoster.id !== roster.id) {
    await SchedulingConflict.updateMany(
      { rosterId: activeRoster.id, type: { $ne: "Team report" }, resolutionStatus: { $nin: ["Resolved", "Informational"] } },
      { $set: { resolutionStatus: "Resolved", resolved: true, resolvedAt: new Date(), resolutionReason: "Superseded by a newer roster draft." } },
    );
  }

  await upsert(Roster, { id: roster.id }, rosterDocument);
  await RosterEntry.deleteMany({ rosterId: roster.id });
  if (entries.length) await RosterEntry.insertMany(entries.map((entry) => ({ ...entry, rosterId: roster.id })));

  const conflicts = validation.conflicts.map((conflict) => ({ ...conflict, rosterId: roster.id, detail: conflict.description, resolved: conflict.resolutionStatus === "Informational" }));
  const conflictIds = conflicts.map((conflict) => conflict.id);
  await SchedulingConflict.updateMany(
    { rosterId: roster.id, type: { $ne: "Team report" }, id: { $nin: conflictIds }, resolutionStatus: { $ne: "Informational" } },
    { $set: { resolutionStatus: "Resolved", resolved: true, resolvedAt: new Date() } },
  );
  for (const conflict of conflicts) await upsert(SchedulingConflict, { id: conflict.id }, conflict);
  return validation;
}

export async function refreshRosterAfterChange(affected) {
  const workspace = await readWorkspace();
  const roster = workspace.data.roster;
  if (!roster.entries.length && !workspace.data.assignments.length) return;
  const jobId = `impact-${Date.now()}`;
  await upsert(AutomationJob, { id: jobId }, {
    id: jobId,
    type: roster.entries.length ? "Automatic roster update" : "Automatic roster generation",
    status: "Running",
    payload: affected,
    startedAt: new Date(),
  });

  try {
    const result = roster.entries.length
      ? regenerateRosterPart(workspace.data, roster, affected)
      : generateRoster(workspace.data, roster.year, roster.month);
    const validation = await saveRoster(result.roster, workspace.data);
    await AutomationJob.updateOne({ id: jobId }, {
      $set: { status: "Complete", result: { rosterId: result.roster.id, gaps: validation.gaps.length, conflicts: validation.errors.length }, finishedAt: new Date() },
    });
  } catch (error) {
    await AutomationJob.updateOne({ id: jobId }, {
      $set: { status: "Failed", error: error.message || "Roster automation failed.", finishedAt: new Date() },
    });
    throw error;
  }
}

export async function writeWorkspaceAction(action, payload, user) {
  await connectToDatabase();
  let warning = "";

  if (action === "employee.update") {
    const employee = await Employee.findOne({ id: payload.id }).lean();
    if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");
    await Employee.updateOne({ id: payload.id }, { $set: payload.changes }, { runValidators: true });
    const dates = new Set();
    if (employee && payload.changes.weeklyOff !== employee.weeklyOff) {
      const workspace = await readWorkspace();
      const roster = workspace.data.roster;
      const count = new Date(roster.year, roster.month + 1, 0).getDate();
      for (let day = 1; day <= count; day += 1) {
        if (new Date(roster.year, roster.month, day).getDay() === payload.changes.weeklyOff) {
          dates.add(`${roster.year}-${String(roster.month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
        }
      }
      if (dates.size) await refreshRosterAfterChange({ dates });
    }
  } else if (action === "employee.preferences.update") {
    const employee = await Employee.findOne({ id: payload.id }).lean();
    if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");
    await Employee.updateOne({ id: employee.id }, { $set: payload.changes }, { runValidators: true });
    await AuditLog.create({
      id: `audit-${Date.now()}`,
      actorId: user.id,
      user: user.name,
      action: "Availability preferences updated",
      detail: employee.name,
      createdAt: new Date(),
    });
    if ((employee.brandIds || []).length) await refreshRosterAfterChange({ brandIds: employee.brandIds });
  } else if (action === "assignment.create") {
    const employee = await Employee.findOne({ id: payload.employeeId }).lean();
    const brand = await Brand.findOne({ id: payload.brandId, active: { $ne: false } }).lean();
    if (!employee || !brand || payload.processIds.some((id) => !employee.skills.includes(id) || !brand.processes.includes(id))) {
      throw new Error("ASSIGNMENT_NOT_ELIGIBLE");
    }
    const current = await Assignment.findOne({ employeeId: payload.employeeId, brandId: payload.brandId }).lean();
    const processIds = [...new Set([...(current?.processIds || []), ...payload.processIds])];
    await upsert(Assignment, { employeeId: payload.employeeId, brandId: payload.brandId }, {
      id: current?.id || payload.id,
      employeeId: payload.employeeId,
      brandId: payload.brandId,
      processIds,
      active: true,
    });
    if (!(employee.brandIds || []).includes(brand.id)) {
      await Employee.updateOne({ id: employee.id }, { $addToSet: { brandIds: brand.id } });
    }
    await upsert(AuditLog, { id: `audit-${payload.id}` }, {
      id: `audit-${payload.id}`,
      actorId: user.id,
      user: user.name,
      action: "Resource assignment added",
      detail: `${employee.name} · ${brand.name}`,
      createdAt: new Date(),
    });
    try {
      await refreshRosterAfterChange({ brandIds: [brand.id] });
    } catch (error) {
      console.error("Assignment saved, but automatic roster refresh failed:", error);
      warning = "Assignment saved, but automatic roster update failed. Check the roster and automation status.";
    }
  } else if (action === "leave.update") {
    const leave = await Leave.findOne({ id: payload.id }).lean();
    if (!leave) throw new Error("LEAVE_NOT_FOUND");
    await Leave.updateOne({ id: payload.id }, { $set: { status: payload.status, decisionBy: user.name } }, { runValidators: true });
    if (leave) {
      const workspace = await readWorkspace();
      const prefix = `${workspace.data.roster.year}-${String(workspace.data.roster.month + 1).padStart(2, "0")}`;
      const dates = new Set();
      const first = new Date(`${leave.startDate}T12:00:00`);
      const last = new Date(`${leave.endDate}T12:00:00`);
      for (let date = new Date(first); date <= last; date.setDate(date.getDate() + 1)) {
        const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        if (dateKey.startsWith(prefix)) dates.add(dateKey);
      }
      if (dates.size) await refreshRosterAfterChange({ dates });
    }
  } else if (action === "leave.create") {
    const employee = await Employee.findOne({ id: payload.employeeId }).lean();
    if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");
    await upsert(Leave, { id: payload.id }, payload);
    await upsert(AuditLog, { id: `audit-${payload.id}` }, {
      id: `audit-${payload.id}`,
      actorId: user.id,
      user: user.name,
      action: "Leave request submitted",
      detail: `${payload.type} · ${payload.startDate} to ${payload.endDate}`,
    });
    await upsert(Notification, { id: `notification-${payload.id}` }, {
      id: `notification-${payload.id}`,
      message: `${employee.name} requested ${payload.type.toLowerCase()} from ${payload.startDate} to ${payload.endDate}.`,
      type: "Leave request",
      podId: employee.podId,
      read: false,
    });
  } else if (action === "conflict.report") {
    const employee = await Employee.findOne({ id: payload.employeeId }).lean();
    if (!employee || employee.podId !== user.podId) throw new Error("EMPLOYEE_NOT_FOUND");
    const current = await readWorkspace();
    await upsert(SchedulingConflict, { id: payload.id }, {
      id: payload.id,
      rosterId: current.data.roster.id || "none",
      date: payload.date,
      type: "Team report",
      severity: "Soft Constraint",
      employeeId: employee.id,
      detail: payload.detail,
      reportedBy: user.id,
      reportedByName: user.name,
      resolved: false,
    });
    await upsert(AuditLog, { id: `audit-${payload.id}` }, {
      id: `audit-${payload.id}`,
      actorId: user.id,
      user: user.name,
      action: "Scheduling conflict reported",
      detail: `${employee.name} · ${payload.detail}`,
      createdAt: new Date(),
    });
  } else if (action === "conflict.resolve") {
    const result = await SchedulingConflict.updateOne({ id: payload.id, type: "Team report" }, { $set: { resolved: true, resolutionStatus: "Resolved", resolvedBy: user.name, resolvedAt: new Date() } });
    if (!result.matchedCount) throw new Error("CONFLICT_NOT_FOUND");
    await upsert(AuditLog, { id: `audit-${payload.id}-resolved` }, {
      id: `audit-${payload.id}-resolved`,
      actorId: user.id,
      user: user.name,
      action: "Scheduling report resolved",
      detail: payload.id,
      createdAt: new Date(),
    });
  } else if (action === "rule.update") {
    const brand = await Brand.findOne({ id: payload.brandId }).lean();
    if (!brand) throw new Error("BRAND_NOT_FOUND");
    if (payload.changes.processRules) {
      const processIds = payload.changes.processRules.map((item) => item.processId);
      if (new Set(processIds).size !== processIds.length || processIds.some((processId) => !brand.processes.includes(processId))) {
        throw new Error("PROCESS_RULES_INVALID");
      }
    }
    await WorkingRule.updateOne({ brandId: payload.brandId }, { $set: payload.changes }, { runValidators: true });
    const rule = await WorkingRule.findOne({ brandId: payload.brandId }).lean();
    if (!rule) throw new Error("WORKING_RULE_NOT_FOUND");
    if (payload.changes.workingDays) {
      const days = rule.workingDays;
      const calendar = days.length === 7
        ? "365 days"
        : days.join(",") === "1,2,3,4,5"
          ? "Weekdays"
          : days.join(",") === "1,2,3,4,5,6"
            ? "No Sundays"
            : "Custom";
      await Brand.updateOne({ id: payload.brandId }, { $set: { calendar } });
    }
    await refreshRosterAfterChange({ brandIds: [payload.brandId] });
  } else if (action === "roster.save") {
    const current = await readWorkspace();
    await saveRoster(payload, current.data);
  } else if (action === "audit.create") {
    await upsert(AuditLog, { id: payload.id }, {
      id: payload.id,
      actorId: user.id,
      user: user.name,
      action: payload.action,
      detail: payload.detail,
      createdAt: new Date(),
    });
  } else if (action === "brand.create") {
    const podIds = [...new Set(payload.podIds || [payload.podId])];
    const podCount = await Pod.countDocuments({ id: { $in: podIds }, active: { $ne: false } });
    const processCount = await Process.countDocuments({ id: { $in: payload.processes }, active: { $ne: false } });
    if (podCount !== podIds.length || processCount !== new Set(payload.processes).size) throw new Error("BRAND_REFERENCE_NOT_FOUND");
    const existingBrand = await Brand.findOne({ name: payload.name }).select("id").lean();
    if (existingBrand && existingBrand.id !== payload.id) throw new Error("BRAND_NAME_EXISTS");
    await upsert(Brand, { id: payload.id }, { ...payload, podId: podIds[0], podIds, coverage: payload.coverage });
    const days = payload.calendar === "Weekdays" ? [1, 2, 3, 4, 5] : payload.calendar === "No Sundays" ? [1, 2, 3, 4, 5, 6] : [0, 1, 2, 3, 4, 5, 6];
    await upsert(WorkingRule, { brandId: payload.id }, { id: `rule-${payload.id}`, brandId: payload.id, workingDays: days, minimumStaff: payload.coverage });
  } else if (action === "availability.create") {
    if (!(await Employee.exists({ id: payload.employeeId }))) throw new Error("EMPLOYEE_NOT_FOUND");
    await upsert(Availability, { employeeId: payload.employeeId, date: payload.date }, payload);
    await refreshRosterAfterChange({ dates: new Set([payload.date]) });
  } else if (action === "holiday.create") {
    await upsert(PublicHoliday, { id: payload.id }, payload);
    await refreshRosterAfterChange({ dates: new Set([payload.date]) });
  } else if (action === "pod.create") {
    await upsert(Pod, { id: payload.id }, payload);
  } else if (action === "process.create") {
    await upsert(Process, { id: payload.id }, payload);
  } else {
    throw new Error("Unknown workspace action.");
  }

  return { persisted: true, ...(warning ? { warning } : {}) };
}
