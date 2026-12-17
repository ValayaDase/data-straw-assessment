function isOnLeave(employeeId, date, leaveRequests) {
  return leaveRequests.some((leave) => {
    return (
      leave.employeeId === employeeId &&
      leave.status === "Approved" &&
      date >= leave.startDate &&
      date <= leave.endDate
    );
  });
}

function isUnavailable(employeeId, date, availability) {
  return availability.some((item) => item.employeeId === employeeId && item.date === date && item.status !== "Available");
}

function getDateKey(year, month, day) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function getWeekKey(dateKey) {
  const date = new Date(`${dateKey}T12:00:00`);
  const firstDay = new Date(date.getFullYear(), 0, 1);
  const week = Math.ceil(((date - firstDay) / 86400000 + firstDay.getDay() + 1) / 7);
  return `${date.getFullYear()}-${week}`;
}

function canWorkOnDate(brand, rule, date, holiday) {
  const dayOfWeek = date.getDay();
  if (holiday && brand.calendar !== "365 days") return false;
  return rule.workingDays.includes(dayOfWeek);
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
      if (!rule || !canWorkOnDate(brand, rule, date, holiday)) return;
      brand.processes.forEach((processId) => {
        needs.push({ date: dateKey, brandId: brand.id, processId, minimumStaff: rule.minimumStaff });
      });
    });
  }
  return needs;
}

export function validateRoster(roster, data) {
  const errors = [];
  const preferences = [];
  const entries = roster.entries || [];
  const seen = new Set();

  entries.forEach((entry) => {
    const employee = data.employees.find((person) => person.id === entry.employeeId);
    const brand = data.brands.find((item) => item.id === entry.brandId);
    const assignment = data.assignments.find((item) => {
      return item.employeeId === entry.employeeId && item.brandId === entry.brandId && item.active;
    });

    if (!employee || !brand || !assignment) {
      errors.push({ type: "Invalid assignment", date: entry.date, entry });
      return;
    }

    if (!employee.skills.includes(entry.processId) || !assignment.processIds.includes(entry.processId)) {
      errors.push({ type: "Process eligibility", date: entry.date, entry });
    }

    if (!brand.processes.includes(entry.processId)) {
      errors.push({ type: "Process not offered by brand", date: entry.date, entry });
    }

    const rule = data.workingRules.find((item) => item.brandId === brand.id);
    const day = new Date(`${entry.date}T12:00:00`).getDay();
    if (!rule?.workingDays.includes(day)) {
      errors.push({ type: "Brand calendar conflict", date: entry.date, entry });
    }

    if (employee.weeklyOff === day) {
      errors.push({ type: "Weekly off conflict", date: entry.date, entry });
    }
    if (employee.preferredDaysOff?.includes(day) && employee.weeklyOff !== day) {
      preferences.push({ type: "Preferred day off", date: entry.date, entry });
    }

    if (isOnLeave(employee.id, entry.date, data.leaveRequests)) {
      errors.push({ type: "Approved leave conflict", date: entry.date, entry });
    }

    if (isUnavailable(employee.id, entry.date, data.availability || [])) {
      errors.push({ type: "Unavailable assignment", date: entry.date, entry });
    }

    if (employee.status !== "Active") {
      errors.push({ type: "Inactive employee assignment", date: entry.date, entry });
    }

    const holiday = data.publicHolidays.find((item) => item.date === entry.date);
    if (holiday && brand.calendar !== "365 days") {
      errors.push({ type: "Public holiday conflict", date: entry.date, entry });
    }

    const key = `${entry.employeeId}-${entry.date}`;
    if (seen.has(key)) errors.push({ type: "Overlapping assignments", date: entry.date, entry });
    seen.add(key);
  });

  const gaps = [];
  const grouped = new Map();
  entries.forEach((entry) => {
    const key = `${entry.date}-${entry.brandId}-${entry.processId}`;
    grouped.set(key, (grouped.get(key) || 0) + 1);
  });

  const weeklyDays = new Map();
  entries.forEach((entry) => {
    const key = `${entry.employeeId}::${getWeekKey(entry.date)}`;
    if (!weeklyDays.has(key)) weeklyDays.set(key, new Set());
    weeklyDays.get(key).add(entry.date);
  });

  weeklyDays.forEach((dates, key) => {
    const employeeId = key.split("::")[0];
    const employee = data.employees.find((person) => person.id === employeeId);
    if (employee && dates.size > employee.maxDaysPerWeek) {
      errors.push({ type: "Weekly work limit", employeeId, dates: [...dates] });
    }
  });

  const coverageNeeds = getMonthlyCoverageNeeds(data, roster.year, roster.month);
  coverageNeeds.forEach((need) => {
    const key = `${need.date}-${need.brandId}-${need.processId}`;
    const assigned = grouped.get(key) || 0;
    if (assigned < need.minimumStaff) {
      gaps.push({ ...need, assigned, missing: need.minimumStaff - assigned });
    }
  });

  return { valid: errors.length === 0 && gaps.length === 0, errors, gaps, preferences, coverageNeeds };
}

export function generateRoster(data, year, month) {
  const entries = [];
  const coverageNeeds = [];
  const workload = new Map();
  const weeklyDays = new Map();
  const weekendWorkload = new Map();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, month, day);
    const dateKey = getDateKey(year, month, day);
    const holiday = data.publicHolidays.find((item) => item.date === dateKey);
    const usedToday = new Set();
    const dailyNeeds = [];

    data.brands.forEach((brand) => {
      if (brand.active === false) return;
      const rule = data.workingRules.find((item) => item.brandId === brand.id);
      if (!rule || !canWorkOnDate(brand, rule, date, holiday)) return;

      brand.processes.forEach((processId) => {
        dailyNeeds.push({
          date: dateKey,
          brandId: brand.id,
          processId,
          minimumStaff: rule.minimumStaff,
        });
      });
    });

    coverageNeeds.push(...dailyNeeds);

    // Fill the hardest roles first so a multi-skilled employee is not used
    // where a specialist could have covered the work.
    dailyNeeds.sort((left, right) => {
      const countCandidates = (need) => data.assignments.filter((assignment) => {
        if (!assignment.active || assignment.brandId !== need.brandId || !assignment.processIds.includes(need.processId)) return false;
        const employee = data.employees.find((person) => person.id === assignment.employeeId);
        return employee && employee.status === "Active" && employee.skills.includes(need.processId)
          && employee.weeklyOff !== date.getDay()
          && !isOnLeave(employee.id, dateKey, data.leaveRequests)
          && !isUnavailable(employee.id, dateKey, data.availability || [])
          && (weeklyDays.get(`${employee.id}::${getWeekKey(dateKey)}`)?.size || 0) < employee.maxDaysPerWeek;
      }).length;
      const scarcity = countCandidates(left) - countCandidates(right);
      if (scarcity) return scarcity;
      return `${left.brandId}-${left.processId}`.localeCompare(`${right.brandId}-${right.processId}`);
    });

    for (const need of dailyNeeds) {
      for (let seat = 0; seat < need.minimumStaff; seat += 1) {
        const candidates = data.assignments
          .filter((assignment) => assignment.active && assignment.brandId === need.brandId && assignment.processIds.includes(need.processId))
          .map((assignment) => data.employees.find((person) => person.id === assignment.employeeId))
          .filter((person) => person && person.status === "Active" && person.skills.includes(need.processId)
            && !usedToday.has(person.id)
            && person.weeklyOff !== date.getDay()
            && !isOnLeave(person.id, dateKey, data.leaveRequests)
            && !isUnavailable(person.id, dateKey, data.availability || [])
            && (weeklyDays.get(`${person.id}::${getWeekKey(dateKey)}`)?.size || 0) < person.maxDaysPerWeek)
          .sort((left, right) => {
            const weekendDay = date.getDay() === 0 || date.getDay() === 6;
            const leftScore = (workload.get(left.id) || 0)
              + (left.preferredDaysOff?.includes(date.getDay()) ? 3 : 0)
              + (weekendDay ? weekendWorkload.get(left.id) || 0 : 0);
            const rightScore = (workload.get(right.id) || 0)
              + (right.preferredDaysOff?.includes(date.getDay()) ? 3 : 0)
              + (weekendDay ? weekendWorkload.get(right.id) || 0 : 0);
            return leftScore - rightScore || left.name.localeCompare(right.name);
          });

        const selected = candidates[0];
        if (!selected) continue;

        usedToday.add(selected.id);
        workload.set(selected.id, (workload.get(selected.id) || 0) + 1);
        if (date.getDay() === 0 || date.getDay() === 6) {
          weekendWorkload.set(selected.id, (weekendWorkload.get(selected.id) || 0) + 1);
        }
        const weekKey = `${selected.id}::${getWeekKey(dateKey)}`;
        if (!weeklyDays.has(weekKey)) weeklyDays.set(weekKey, new Set());
        weeklyDays.get(weekKey).add(dateKey);
        entries.push({
          id: `${dateKey}-${need.brandId}-${need.processId}-${seat}`,
          date: dateKey,
          employeeId: selected.id,
          brandId: need.brandId,
          processId: need.processId,
          source: "Generated",
        });
      }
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
  const assignedToday = new Set(
    entry.date
      ? data.roster.entries.filter((item) => item.date === entry.date).map((item) => item.employeeId)
      : [],
  );
  const day = entry.date ? new Date(`${entry.date}T12:00:00`).getDay() : null;

  return data.assignments
    .filter((assignment) => {
      return (
        assignment.active &&
        assignment.brandId === entry.brandId &&
        assignment.processIds.includes(entry.processId) &&
        assignment.employeeId !== entry.employeeId &&
        !unavailableIds.includes(assignment.employeeId)
      );
    })
    .map((assignment) => data.employees.find((person) => person.id === assignment.employeeId))
    .filter((employee) => employee && employee.status === "Active")
    .filter((employee) => employee.skills.includes(entry.processId))
    .filter((employee) => !assignedToday.has(employee.id))
    .filter((employee) => day === null || employee.weeklyOff !== day)
    .filter((employee) => !entry.date || !isOnLeave(employee.id, entry.date, data.leaveRequests))
    .filter((employee) => !entry.date || !isUnavailable(employee.id, entry.date, data.availability || []))
    .filter((employee) => {
      if (!entry.date) return true;
      const workedDays = new Set(data.roster.entries.filter((item) => item.employeeId === employee.id && getWeekKey(item.date) === getWeekKey(entry.date)).map((item) => item.date));
      return workedDays.size < employee.maxDaysPerWeek;
    })
    .slice(0, 5);
}

export function regenerateRosterPart(data, roster, affected = {}) {
  const generated = generateRoster(data, roster.year, roster.month).roster;
  const isAffected = (entry) => {
    if (affected.dates && affected.dates.has(entry.date)) return true;
    if (affected.brandIds && affected.brandIds.includes(entry.brandId)) return true;
    return false;
  };

  const preservedEntries = roster.entries.filter((entry) => !isAffected(entry));
  const changedEntries = generated.entries.filter(isAffected);
  const nextRoster = {
    ...generated,
    id: roster.status === "Published" ? `${roster.id}-draft` : roster.id,
    status: "Draft",
    entries: [...preservedEntries, ...changedEntries].sort((left, right) => left.date.localeCompare(right.date)),
  };

  return { roster: nextRoster, validation: validateRoster(nextRoster, data) };
}
