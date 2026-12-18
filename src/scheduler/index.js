function getApprovedLeave(employeeId, date, leaveRequests = []) {
  return leaveRequests.find((leave) => leave.employeeId === employeeId && leave.status === "Approved" && date >= leave.startDate && date <= leave.endDate);
}

function isOnLeave(employeeId, date, leaveRequests) {
  return Boolean(getApprovedLeave(employeeId, date, leaveRequests));
}

function isUnavailable(employeeId, date, availability) {
  return availability.some((item) => item.employeeId === employeeId && item.date === date && item.status !== "Available");
}

function getDateKey(year, month, day) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isValidDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const date = new Date(`${value}T12:00:00`);
  return !Number.isNaN(date.getTime()) && getDateKey(date.getFullYear(), date.getMonth(), date.getDate()) === value;
}

function createDraftEntryId() {
  return `draft-entry-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
}

function getWeekKey(dateKey) {
  const date = new Date(`${dateKey}T12:00:00`);
  date.setDate(date.getDate() - date.getDay());
  return getDateKey(date.getFullYear(), date.getMonth(), date.getDate());
}

function getProcessRule(rule, processId) {
  return rule.processRules?.find((item) => item.processId === processId);
}

function getMaxDaysPerWeek(employee) {
  return Number.isInteger(employee.maxDaysPerWeek) ? employee.maxDaysPerWeek : 5;
}

export function explainCoverageGap(data, gap, entries = [], assignedEmployeeIds = []) {
  const brand = data.brands.find((item) => item.id === gap.brandId);
  const process = data.processes.find((item) => item.id === gap.processId);
  const brandName = brand?.name || "This brand";
  const processName = process?.name || "the required process";
  const activeEmployees = data.employees.filter((employee) => employee.status === "Active");
  const skilled = activeEmployees.filter((employee) => employee.skills.includes(gap.processId));
  if (skilled.length === 0) return `No active employee has the ${processName} skill in the employee records.`;

  const brandPodIds = brand?.podIds?.length ? brand.podIds : brand?.podId ? [brand.podId] : [];
  const linked = skilled.filter((employee) => employee.brandIds?.includes(gap.brandId) || brandPodIds.includes(employee.podId));
  if (linked.length === 0) return `${skilled.length} active employee(s) have ${processName} skill, but none is assigned to ${brandName} or belongs to one of its linked pods.`;
  if (linked.length < gap.minimumStaff) return `Only ${linked.length} active employee(s) linked to ${brandName} have ${processName} skill; the daily target is ${gap.minimumStaff}. Add qualified employees or lower an incorrect target.`;

  const day = new Date(`${gap.date}T12:00:00`).getDay();
  const alreadyAssigned = new Set(assignedEmployeeIds);
  const bookedToday = new Set(entries.filter((entry) => entry.date === gap.date).map((entry) => entry.employeeId));
  const blocked = { "weekly off": 0, leave: 0, unavailable: 0, "already assigned today": 0, "weekly work limit": 0 };
  let available = 0;

  for (const employee of linked) {
    if (alreadyAssigned.has(employee.id)) continue;
    if (employee.weeklyOff === day) { blocked["weekly off"] += 1; continue; }
    if (getApprovedLeave(employee.id, gap.date, data.leaveRequests)) { blocked.leave += 1; continue; }
    if (isUnavailable(employee.id, gap.date, data.availability || [])) { blocked.unavailable += 1; continue; }
    if (bookedToday.has(employee.id)) { blocked["already assigned today"] += 1; continue; }
    const weekKey = getWeekKey(gap.date);
    const workedDays = new Set(entries.filter((entry) => entry.employeeId === employee.id && getWeekKey(entry.date) === weekKey).map((entry) => entry.date));
    if (workedDays.size >= getMaxDaysPerWeek(employee)) { blocked["weekly work limit"] += 1; continue; }
    available += 1;
  }

  const blockers = Object.entries(blocked).filter(([, count]) => count > 0).map(([reason, count]) => `${count} blocked by ${reason}`);
  const stillNeeded = Math.max(0, gap.missing - available);
  return `${brandName} needs ${gap.minimumStaff} ${processName} employee(s) on ${gap.date}; ${gap.assigned} are scheduled and ${gap.missing} more are needed. ${available} additional linked employee(s) meet the schedule rules${blockers.length ? `; ${blockers.join(", ")}` : ""}.${stillNeeded ? ` ${stillNeeded} position(s) remain unfilled because the available qualified workforce is insufficient.` : ""}`;
}

function canWorkOnDate(brand, rule, date, holiday, processId) {
  const dayOfWeek = date.getDay();
  if (holiday && brand.calendar !== "365 days") return false;
  if (!rule.workingDays?.includes(dayOfWeek)) return false;
  const processRule = getProcessRule(rule, processId);
  return !processRule || processRule.workingDays.includes(dayOfWeek);
}

function getMonthlyCoverageNeeds(data, year, month) {
  const needs = [];
  const count = new Date(year, month + 1, 0).getDate();

  for (let day = 1; day <= count; day += 1) {
    const date = new Date(year, month, day);
    const dateKey = getDateKey(year, month, day);
    const holiday = data.publicHolidays.find((item) => item.date === dateKey);
    data.brands.forEach((brand) => {
      if (brand.active === false) return;
      const rule = data.workingRules.find((item) => item.brandId === brand.id);
      if (!rule) return;
      brand.processes.forEach((processId) => {
        const processRule = getProcessRule(rule, processId);
        if (!canWorkOnDate(brand, rule, date, holiday, processId)) return;
        needs.push({ date: dateKey, brandId: brand.id, processId, minimumStaff: processRule?.minimumStaff || rule.minimumStaff });
      });
    });
  }
  return needs;
}

export function validateRoster(roster, data) {
  const errors = [];
  const preferences = [];
  const conflicts = [];
  const entries = roster.entries || [];
  const byEmployeeAndDate = new Map();
  const hardInvalidEntryIds = new Set();

  function addConflict(type, severity, fields = {}) {
    const relatedEntryIds = [...new Set(fields.relatedEntryIds || (fields.entry?.id ? [fields.entry.id] : []))];
    const identity = [type, fields.date || "", fields.employeeId || fields.entry?.employeeId || "", fields.brandId || fields.entry?.brandId || "", fields.processId || fields.entry?.processId || "", fields.podId || "", relatedEntryIds.join(",")].join("|");
    conflicts.push({
      id: `conflict:${identity}`,
      type,
      severity,
      employeeId: fields.employeeId || fields.entry?.employeeId,
      brandId: fields.brandId || fields.entry?.brandId,
      processId: fields.processId || fields.entry?.processId,
      podId: fields.podId,
      date: fields.date || fields.entry?.date,
      description: fields.description || type,
      relatedEntryIds,
      expectedCoverage: fields.expectedCoverage,
      actualCoverage: fields.actualCoverage,
      resolutionStatus: severity === "Informational" ? "Informational" : "Open",
    });
  }

  const activeBrands = data.brands.filter((brand) => brand.active !== false);
  const monthStart = `${roster.year}-${String(roster.month + 1).padStart(2, "0")}-01`;
  (data.pods || []).filter((pod) => pod.active !== false).forEach((pod) => {
    const lead = pod.leadEmployeeId
      ? data.employees.find((person) => person.id === pod.leadEmployeeId)
      : data.employees.find((person) => person.podId === pod.id && person.name === pod.lead);
    if (lead && lead.status === "Active" && lead.podId === pod.id) return;
    errors.push({ type: "Missing Pod Lead", podId: pod.id });
    addConflict("Missing Pod Lead", "Hard Constraint", { podId: pod.id, date: monthStart, description: `${pod.name} needs an active employee from the same pod assigned as its Pod Lead.` });
  });
  activeBrands.forEach((brand) => {
    if (!brand.processes?.length) {
      errors.push({ type: "Missing process requirements", brandId: brand.id });
      addConflict("Missing process requirements", "Hard Constraint", { date: monthStart, brandId: brand.id, description: `${brand.name} has no process requirements, so coverage cannot be planned.` });
    }
    if (!data.workingRules.some((rule) => rule.brandId === brand.id)) {
      errors.push({ type: "Missing working rule", brandId: brand.id });
      addConflict("Missing working rule", "Hard Constraint", { date: monthStart, brandId: brand.id, description: `${brand.name} has no working rule. Configure operating days and staffing.` });
    }
  });

  entries.forEach((entry) => {
    const employee = data.employees.find((person) => person.id === entry.employeeId);
    const brand = activeBrands.find((item) => item.id === entry.brandId);
    const assignment = data.assignments.find((item) => {
      return item.employeeId === entry.employeeId && item.brandId === entry.brandId && item.active;
    });

    if (!employee || !brand || !assignment) {
      errors.push({ type: "Invalid assignment", date: entry.date, entry });
      hardInvalidEntryIds.add(entry.id);
      addConflict("Employee assignment / eligibility", "Hard Constraint", { entry, description: "The employee, brand, or active assignment is missing." });
    }

    if (employee && assignment && (!employee.skills.includes(entry.processId) || !assignment.processIds.includes(entry.processId) || !brand?.processes.includes(entry.processId) || !data.processes.some((item) => item.id === entry.processId && item.active !== false))) {
      errors.push({ type: "Process eligibility", date: entry.date, entry });
      hardInvalidEntryIds.add(entry.id);
      addConflict("Employee assignment / eligibility", "Hard Constraint", { entry, description: "The employee is not eligible for this brand and process." });
    }

    if (brand && !brand.processes.includes(entry.processId)) {
      errors.push({ type: "Process not offered by brand", date: entry.date, entry });
      hardInvalidEntryIds.add(entry.id);
      addConflict("Employee assignment / eligibility", "Hard Constraint", { entry, description: "This process is not offered by the selected brand." });
    }

    const hasValidDate = isValidDateKey(entry.date);
    if (!hasValidDate) {
      errors.push({ type: "Invalid assignment date", date: entry.date, entry });
      hardInvalidEntryIds.add(entry.id);
      addConflict("Invalid assignment date", "Hard Constraint", { entry, description: "This roster entry does not contain a valid calendar date." });
    }
    if (hasValidDate) {
      const entryDate = new Date(`${entry.date}T12:00:00`);
      if (entryDate.getFullYear() !== roster.year || entryDate.getMonth() !== roster.month) {
        errors.push({ type: "Assignment outside roster month", date: entry.date, entry });
        hardInvalidEntryIds.add(entry.id);
        addConflict("Assignment outside roster month", "Hard Constraint", { entry, description: "This assignment is outside the roster’s selected month." });
      }
    }

    const rule = brand && data.workingRules.find((item) => item.brandId === brand.id);
    const day = new Date(`${entry.date}T12:00:00`).getDay();
    if (brand && rule && hasValidDate && !canWorkOnDate(brand, rule, new Date(`${entry.date}T12:00:00`), null, entry.processId)) {
      errors.push({ type: "Brand calendar conflict", date: entry.date, entry });
      hardInvalidEntryIds.add(entry.id);
      addConflict("Brand calendar conflict", "Hard Constraint", { entry, description: "This brand is not scheduled to operate on this date." });
    }

    if (employee && hasValidDate && employee.weeklyOff === day) {
      errors.push({ type: "Weekly off conflict", date: entry.date, entry });
      hardInvalidEntryIds.add(entry.id);
      addConflict("Weekly-off conflict", "Hard Constraint", { entry, description: "The assignment falls on the employee’s weekly off." });
    }
    if (employee && employee.preferredDaysOff?.includes(day) && employee.weeklyOff !== day) {
      preferences.push({ type: "Preferred day off", date: entry.date, entry });
      addConflict("Soft preference violation", "Soft Constraint", { entry, description: "The employee’s preferred day off could not be honored." });
    }

    const approvedLeave = employee && getApprovedLeave(employee.id, entry.date, data.leaveRequests);
    if (approvedLeave) {
      const isCompOff = approvedLeave.type?.toLowerCase().includes("comp-off");
      const type = isCompOff ? "Comp-off conflict" : "Approved leave conflict";
      errors.push({ type, date: entry.date, entry });
      hardInvalidEntryIds.add(entry.id);
      addConflict(type, "Hard Constraint", { entry, description: isCompOff ? "The employee has an approved comp-off on this date." : "The employee has approved leave on this date." });
    }

    if (employee && isUnavailable(employee.id, entry.date, data.availability || [])) {
      const unavailable = data.availability.find((item) => item.employeeId === employee.id && item.date === entry.date);
      const type = unavailable?.status === "Comp-off" ? "Comp-off conflict" : "Unavailable assignment";
      errors.push({ type, date: entry.date, entry });
      hardInvalidEntryIds.add(entry.id);
      addConflict(unavailable?.status === "Comp-off" ? "Comp-off conflict" : "Availability conflict", "Hard Constraint", { entry, description: unavailable?.status === "Comp-off" ? "The employee has a comp-off on this date." : "The employee is marked unavailable on this date." });
    }

    if (employee && employee.status !== "Active") {
      errors.push({ type: "Inactive employee assignment", date: entry.date, entry });
      hardInvalidEntryIds.add(entry.id);
      addConflict("Employee assignment / eligibility", "Hard Constraint", { entry, description: "The assigned employee is not active." });
    }

    const holiday = data.publicHolidays.find((item) => item.date === entry.date);
    if (holiday && brand && brand.calendar !== "365 days") {
      errors.push({ type: "Public holiday conflict", date: entry.date, entry });
      hardInvalidEntryIds.add(entry.id);
      addConflict("Public holiday conflict", "Hard Constraint", { entry, description: "The brand is closed for this public holiday." });
    }

    const key = `${entry.employeeId}-${entry.date}`;
    if (!byEmployeeAndDate.has(key)) byEmployeeAndDate.set(key, []);
    byEmployeeAndDate.get(key).push(entry);
  });

  byEmployeeAndDate.forEach((sameDayEntries) => {
    if (sameDayEntries.length < 2) return;
    const entryIds = sameDayEntries.map((entry) => entry.id);
    sameDayEntries.forEach((entry) => {
      errors.push({ type: "Overlapping assignments", date: entry.date, entry });
      hardInvalidEntryIds.add(entry.id);
      addConflict("Double booking", "Hard Constraint", { entry, relatedEntryIds: entryIds, description: `This employee has ${sameDayEntries.length} assignments on the same date.` });
    });
  });

  const gaps = [];
  const weeklyDays = new Map();
  entries.filter((entry) => isValidDateKey(entry.date)).forEach((entry) => {
    const key = `${entry.employeeId}::${getWeekKey(entry.date)}`;
    if (!weeklyDays.has(key)) weeklyDays.set(key, new Set());
    weeklyDays.get(key).add(entry.date);
  });

  weeklyDays.forEach((dates, key) => {
    const employeeId = key.split("::")[0];
    const employee = data.employees.find((person) => person.id === employeeId);
    if (employee && dates.size > getMaxDaysPerWeek(employee)) {
      const weekEntries = entries.filter((entry) => entry.employeeId === employeeId && getWeekKey(entry.date) === key.split("::")[1]);
      weekEntries.forEach((entry) => hardInvalidEntryIds.add(entry.id));
      const weekStart = new Date(`${weekEntries[0]?.date}T12:00:00`);
      weekStart.setDate(weekStart.getDate() - weekStart.getDay());
      errors.push({ type: "Weekly work limit", employeeId, dates: [...dates] });
      addConflict("Maximum workload violation", "Hard Constraint", { employeeId, date: getDateKey(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate()), relatedEntryIds: weekEntries.map((entry) => entry.id), description: `The employee is scheduled ${dates.size} days in this week; their limit is ${getMaxDaysPerWeek(employee)}.` });
    }
  });

  const coverageNeeds = getMonthlyCoverageNeeds(data, roster.year, roster.month);
  // A new workspace has requirements but no roster to compare against yet.
  // Do not report every planned staffing slot as a coverage gap until a draft exists.
  if (roster.status !== "Not generated") coverageNeeds.forEach((need) => {
    const eligibleEntries = entries.filter((entry) => entry.date === need.date && entry.brandId === need.brandId && entry.processId === need.processId && !hardInvalidEntryIds.has(entry.id));
    const assigned = new Set(eligibleEntries.map((entry) => entry.employeeId)).size;
    if (assigned < need.minimumStaff) {
      const missing = need.minimumStaff - assigned;
      const explanation = explainCoverageGap(data, { ...need, assigned, missing }, entries, eligibleEntries.map((entry) => entry.employeeId));
      gaps.push({ ...need, assigned, missing, explanation });
      const relatedEntryIds = entries.filter((entry) => entry.date === need.date && entry.brandId === need.brandId && entry.processId === need.processId).map((entry) => entry.id);
      addConflict("Coverage gap", "Hard Constraint", { ...need, relatedEntryIds, expectedCoverage: need.minimumStaff, actualCoverage: assigned, description: explanation });
    }
  });

  entries.filter((entry) => entry.source === "Manual").forEach((entry) => addConflict("Manual override", "Informational", { entry, description: "This roster assignment was changed manually." }));

  const uniqueConflicts = [...new Map(conflicts.map((conflict) => [conflict.id, conflict])).values()];
  const valid = !uniqueConflicts.some((conflict) => conflict.severity === "Hard Constraint");
  return { valid, errors, gaps, preferences, conflicts: uniqueConflicts, coverageNeeds };
}

export function generateRoster(data, year, month, options = {}) {
  const coverageNeeds = getMonthlyCoverageNeeds(data, year, month);
  const shouldRegenerate = (entry) => {
    if (!options.affected) return true;
    if (!options.affected.dates?.size && !options.affected.brandIds?.length) return true;
    if (options.affected.dates?.has(entry.date)) return true;
    return Boolean(options.affected.brandIds?.includes(entry.brandId));
  };
  const entries = [...(options.preservedEntries || [])];
  const workload = new Map();
  const weeklyDays = new Map();
  const weekendWorkload = new Map();
  const usedByDate = new Map();

  function recordEntry(entry) {
    const employee = data.employees.find((person) => person.id === entry.employeeId);
    if (!employee) return;
    workload.set(employee.id, (workload.get(employee.id) || 0) + 1);
    if (new Date(`${entry.date}T12:00:00`).getDay() === 0 || new Date(`${entry.date}T12:00:00`).getDay() === 6) {
      weekendWorkload.set(employee.id, (weekendWorkload.get(employee.id) || 0) + 1);
    }
    const weekKey = `${employee.id}::${getWeekKey(entry.date)}`;
    if (!weeklyDays.has(weekKey)) weeklyDays.set(weekKey, new Set());
    weeklyDays.get(weekKey).add(entry.date);
    if (!usedByDate.has(entry.date)) usedByDate.set(entry.date, new Set());
    usedByDate.get(entry.date).add(employee.id);
  }
  entries.forEach(recordEntry);

  const dates = [...new Set(coverageNeeds.filter(shouldRegenerate).map((need) => need.date))].sort();
  for (const dateKey of dates) {
    const date = new Date(`${dateKey}T12:00:00`);
    const dailyNeeds = coverageNeeds.filter((need) => need.date === dateKey && shouldRegenerate(need));
    const usedToday = usedByDate.get(dateKey) || new Set();
    dailyNeeds.sort((left, right) => {
      const countCandidates = (need) => data.assignments.filter((assignment) => {
        if (!assignment.active || assignment.brandId !== need.brandId || !assignment.processIds.includes(need.processId)) return false;
        const employee = data.employees.find((person) => person.id === assignment.employeeId);
        return employee && employee.status === "Active" && employee.skills.includes(need.processId)
          && employee.weeklyOff !== date.getDay()
          && !isOnLeave(employee.id, dateKey, data.leaveRequests)
          && !isUnavailable(employee.id, dateKey, data.availability || [])
          && !usedToday.has(employee.id)
          && (weeklyDays.get(`${employee.id}::${getWeekKey(dateKey)}`)?.size || 0) < getMaxDaysPerWeek(employee);
      }).length;
      return countCandidates(left) - countCandidates(right) || `${left.brandId}-${left.processId}`.localeCompare(`${right.brandId}-${right.processId}`);
    });

    for (const need of dailyNeeds) {
      const alreadyAssigned = entries.filter((entry) => entry.date === dateKey && entry.brandId === need.brandId && entry.processId === need.processId).length;
      for (let seat = alreadyAssigned; seat < need.minimumStaff; seat += 1) {
        const candidates = data.assignments
          .filter((assignment) => assignment.active && assignment.brandId === need.brandId && assignment.processIds.includes(need.processId))
          .map((assignment) => data.employees.find((person) => person.id === assignment.employeeId))
          .filter((person) => person && person.status === "Active" && person.skills.includes(need.processId)
            && !usedToday.has(person.id)
            && person.weeklyOff !== date.getDay()
            && !isOnLeave(person.id, dateKey, data.leaveRequests)
            && !isUnavailable(person.id, dateKey, data.availability || [])
            && (weeklyDays.get(`${person.id}::${getWeekKey(dateKey)}`)?.size || 0) < getMaxDaysPerWeek(person))
          .sort((left, right) => {
            const weekendDay = date.getDay() === 0 || date.getDay() === 6;
            const leftScore = (workload.get(left.id) || 0) + (left.preferredDaysOff?.includes(date.getDay()) ? 3 : 0) + (weekendDay ? weekendWorkload.get(left.id) || 0 : 0);
            const rightScore = (workload.get(right.id) || 0) + (right.preferredDaysOff?.includes(date.getDay()) ? 3 : 0) + (weekendDay ? weekendWorkload.get(right.id) || 0 : 0);
            return leftScore - rightScore || left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
          });
        const selected = candidates[0];
        if (!selected) continue;
        const entry = { id: `${dateKey}-${need.brandId}-${need.processId}-${seat}`, date: dateKey, employeeId: selected.id, brandId: need.brandId, processId: need.processId, source: "Generated" };
        entries.push(entry);
        usedToday.add(selected.id);
        recordEntry(entry);
      }
      usedByDate.set(dateKey, usedToday);
    }
  }

  const roster = {
    id: `roster-${year}-${String(month + 1).padStart(2, "0")}`,
    year,
    month,
    status: "Draft",
    generatedAt: new Date().toISOString(),
    entries,
    coverageNeeds,
  };
  return { roster, validation: validateRoster(roster, data) };
}

export function findReplacementResources(data, entry, unavailableIds = []) {
  const brand = data.brands.find((item) => item.id === entry.brandId);
  const rule = data.workingRules.find((item) => item.brandId === entry.brandId);
  const date = entry.date ? new Date(`${entry.date}T12:00:00`) : null;
  const holiday = entry.date && data.publicHolidays.find((item) => item.date === entry.date);
  if (entry.date && (!brand || !rule || !isValidDateKey(entry.date) || !canWorkOnDate(brand, rule, date, holiday, entry.processId))) return [];
  const assignedToday = new Set(
    entry.date
      ? data.roster.entries.filter((item) => item.date === entry.date).map((item) => item.employeeId)
      : [],
  );
  const day = entry.date ? new Date(`${entry.date}T12:00:00`).getDay() : null;
  const brandPodIds = brand?.podIds?.length ? brand.podIds : brand?.podId ? [brand.podId] : [];
  const candidates = data.employees.filter((employee) => {
    const assignment = data.assignments.find((item) => item.employeeId === employee.id && item.brandId === entry.brandId && item.active);
    const linkedToBrand = employee.brandIds?.includes(entry.brandId) || brandPodIds.includes(employee.podId);
    const hasProcessAssignment = assignment?.processIds.includes(entry.processId);
    return (hasProcessAssignment || (linkedToBrand && employee.skills.includes(entry.processId)))
      && employee.id !== entry.employeeId && !unavailableIds.includes(employee.id);
  });

  return candidates
    .filter((employee) => employee && employee.status === "Active")
    .filter((employee) => employee.skills.includes(entry.processId))
    .filter(() => data.processes.some((item) => item.id === entry.processId && item.active !== false))
    .filter((employee) => !assignedToday.has(employee.id))
    .filter((employee) => day === null || employee.weeklyOff !== day)
    .filter((employee) => !entry.date || !isOnLeave(employee.id, entry.date, data.leaveRequests))
    .filter((employee) => !entry.date || !isUnavailable(employee.id, entry.date, data.availability || []))
    .filter((employee) => {
      if (!entry.date) return true;
      const workedDays = new Set(data.roster.entries.filter((item) => item.employeeId === employee.id && getWeekKey(item.date) === getWeekKey(entry.date)).map((item) => item.date));
      return workedDays.size < getMaxDaysPerWeek(employee);
    })
    .sort((left, right) => {
      const leftLoad = data.roster.entries.filter((item) => item.employeeId === left.id).length;
      const rightLoad = data.roster.entries.filter((item) => item.employeeId === right.id).length;
      return leftLoad - rightLoad || left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
    })
    .slice(0, 5);
}

export function checkLeaveCoverage(data, employeeId, startDate, endDate) {
  const affectedEntries = data.roster.entries.filter((entry) => (
    entry.employeeId === employeeId && entry.date >= startDate && entry.date <= endDate
  )).sort((left, right) => left.date.localeCompare(right.date));
  const affectedIds = new Set(affectedEntries.map((entry) => entry.id));
  const planningData = {
    ...data,
    roster: { ...data.roster, entries: data.roster.entries.filter((entry) => !affectedIds.has(entry.id)) },
  };
  const replacementPlans = affectedEntries.map((entry, index) => {
    const employee = findReplacementResources(planningData, entry, [employeeId])[0] || null;
    if (employee) {
      planningData.roster.entries.push({
        id: `leave-cover-check-${index}`,
        date: entry.date,
        employeeId: employee.id,
        brandId: entry.brandId,
        processId: entry.processId,
      });
    }
    return { entry, employee };
  });
  const uncovered = replacementPlans.filter((plan) => !plan.employee).map((plan) => plan.entry);
  return { covered: uncovered.length === 0, affectedEntries, replacementPlans, uncovered };
}

export function regenerateRosterPart(data, roster, affected = {}) {
  const isAffected = (entry) => {
    if (affected.dates && affected.dates.has(entry.date)) return true;
    if (affected.brandIds && affected.brandIds.includes(entry.brandId)) return true;
    return false;
  };

  const preservedEntries = roster.entries.filter((entry) => !isAffected(entry));
  const generated = generateRoster(data, roster.year, roster.month, { preservedEntries, affected }).roster;
  const entries = generated.entries.sort((left, right) => left.date.localeCompare(right.date) || left.brandId.localeCompare(right.brandId));
  const nextRoster = {
    ...generated,
    id: roster.status === "Published" ? `${roster.id}-draft` : roster.id,
    status: "Draft",
    entries: roster.status === "Published" ? entries.map((entry) => ({ ...entry, id: createDraftEntryId() })) : entries,
  };

  return { roster: nextRoster, validation: validateRoster(nextRoster, data) };
}
