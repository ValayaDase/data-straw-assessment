import test from "node:test";
import assert from "node:assert/strict";
import { checkLeaveCoverage, explainCoverageGap, findReplacementResources, generateRoster, regenerateRosterPart, validateRoster } from "../src/scheduler/index.js";

const weekdays = [1, 2, 3, 4, 5];

function makeWorkspace(options = {}) {
  const processes = [{ id: "p1", active: true }, { id: "p2", active: true }];
  const brands = options.brands || [{ id: "b1", name: "Brand One", active: true, calendar: "Weekdays", processes: ["p1"] }];
  const employees = Array.from({ length: options.employeeCount || 30 }, (_, index) => ({
    id: `e${index + 1}`,
    name: `Employee ${String(index + 1).padStart(2, "0")}`,
    status: "Active",
    skills: ["p1", "p2"],
    weeklyOff: 0,
    preferredDaysOff: [],
    maxDaysPerWeek: 5,
    ...options.employeeOverrides?.[index],
  }));
  const assignments = [];
  for (const employee of employees) {
    for (const brand of brands) {
      assignments.push({ id: `a-${employee.id}-${brand.id}`, employeeId: employee.id, brandId: brand.id, processIds: brand.processes.slice(), active: true });
    }
  }
  return {
    employees,
    brands,
    processes,
    assignments: options.assignments || assignments,
    workingRules: options.workingRules || brands.map((brand) => ({ id: `r-${brand.id}`, brandId: brand.id, workingDays: weekdays, minimumStaff: 1 })),
    leaveRequests: options.leaveRequests || [],
    availability: options.availability || [],
    publicHolidays: options.publicHolidays || [],
    roster: { entries: [] },
  };
}

test("single employee brand creates a valid roster when weekly limits allow it", () => {
  const data = makeWorkspace({ employeeCount: 1 });
  const result = generateRoster(data, 2027, 0);
  assert.equal(result.validation.valid, true);
  assert.ok(result.roster.entries.length > 0);
});

test("30 employees distribute work deterministically across multiple brands", () => {
  const brands = [
    { id: "b1", name: "Brand One", active: true, calendar: "Weekdays", processes: ["p1"] },
    { id: "b2", name: "Brand Two", active: true, calendar: "Weekdays", processes: ["p2"] },
  ];
  const data = makeWorkspace({ brands, employeeCount: 30 });
  data.assignments.forEach((item) => { item.processIds = [item.brandId === "b1" ? "p1" : "p2"]; });
  const first = generateRoster(data, 2027, 0);
  const second = generateRoster(data, 2027, 0);
  assert.equal(first.validation.valid, true);
  assert.deepEqual(first.roster.entries, second.roster.entries);
  const keys = first.roster.entries.map((entry) => `${entry.date}:${entry.employeeId}`);
  assert.equal(new Set(keys).size, keys.length);
});

test("process calendars and staffing override brand defaults", () => {
  const brand = { id: "b1", name: "Brand One", active: true, calendar: "365 days", processes: ["p1", "p2"] };
  const data = makeWorkspace({ brands: [brand], employeeCount: 4, workingRules: [{ brandId: "b1", workingDays: [0, 1, 2, 3, 4, 5, 6], minimumStaff: 2, processRules: [
    { processId: "p1", workingDays: weekdays, minimumStaff: 1 },
    { processId: "p2", workingDays: [6], minimumStaff: 2 },
  ] }] });
  const result = generateRoster(data, 2027, 0);
  assert.equal(result.validation.valid, true);
  assert.ok(result.roster.coverageNeeds.every((need) => need.processId === "p1" ? need.minimumStaff === 1 && weekdays.includes(new Date(`${need.date}T12:00:00`).getDay()) : need.minimumStaff === 2 && new Date(`${need.date}T12:00:00`).getDay() === 6));
});

test("public holidays, approved leave, weekly offs, and comp-offs are respected", () => {
  const data = makeWorkspace({ employeeCount: 3, leaveRequests: [{ employeeId: "e1", status: "Approved", startDate: "2027-01-04", endDate: "2027-01-04", type: "Annual leave" }], availability: [{ employeeId: "e2", date: "2027-01-05", status: "Comp-off" }], publicHolidays: [{ date: "2027-01-06", name: "Holiday" }] });
  const result = generateRoster(data, 2027, 0);
  assert.equal(result.roster.entries.some((entry) => entry.employeeId === "e1" && entry.date === "2027-01-04"), false);
  assert.equal(result.roster.entries.some((entry) => entry.employeeId === "e2" && entry.date === "2027-01-05"), false);
  assert.equal(result.roster.coverageNeeds.some((need) => need.date === "2027-01-06"), false);
  assert.equal(result.validation.valid, true);
});

test("validator flags duplicate bookings and excludes them from valid coverage", () => {
  const data = makeWorkspace({ employeeCount: 2, brands: [
    { id: "b1", name: "Brand One", active: true, calendar: "Weekdays", processes: ["p1"] },
    { id: "b2", name: "Brand Two", active: true, calendar: "Weekdays", processes: ["p2"] },
  ] });
  data.assignments.forEach((item) => { item.processIds = [item.brandId === "b1" ? "p1" : "p2"]; });
  const roster = { year: 2027, month: 0, entries: [
    { id: "x1", date: "2027-01-04", employeeId: "e1", brandId: "b1", processId: "p1" },
    { id: "x2", date: "2027-01-04", employeeId: "e1", brandId: "b2", processId: "p2" },
  ] };
  const validation = validateRoster(roster, data);
  assert.equal(validation.valid, false);
  assert.ok(validation.conflicts.some((item) => item.type === "Double booking"));
  assert.ok(validation.conflicts.some((item) => item.type === "Coverage gap" && item.expectedCoverage === 1 && item.actualCoverage === 0));
});

test("insufficient staffing and invalid manual assignments block publishing", () => {
  const data = makeWorkspace({ employeeCount: 1, workingRules: [{ brandId: "b1", workingDays: weekdays, minimumStaff: 2 }] });
  const generated = generateRoster(data, 2027, 0);
  assert.equal(generated.validation.valid, false);
  assert.ok(generated.validation.gaps.length > 0);
  const manual = { year: 2027, month: 0, entries: [{ id: "bad", date: "2027-01-04", employeeId: "e1", brandId: "b1", processId: "p2", source: "Manual" }] };
  const validation = validateRoster(manual, data);
  assert.equal(validation.valid, false);
  assert.ok(validation.conflicts.some((item) => item.severity === "Hard Constraint"));
});

test("does not report coverage gaps before a roster has been generated", () => {
  const data = makeWorkspace({ employeeCount: 0 });
  const roster = { id: null, year: 2027, month: 0, status: "Not generated", entries: [], coverageNeeds: [] };
  const validation = validateRoster(roster, data);

  assert.equal(validation.gaps.length, 0);
  assert.ok(validation.coverageNeeds.length > 0);
});

test("partial regeneration keeps unaffected entries and respects preserved employee workload", () => {
  const data = makeWorkspace({ employeeCount: 4 });
  const original = generateRoster(data, 2027, 0).roster;
  const preserved = original.entries.find((entry) => entry.date === "2027-01-04");
  const result = regenerateRosterPart(data, original, { dates: new Set(["2027-01-05"]) });
  assert.ok(result.roster.entries.some((entry) => entry.id === preserved.id));
  assert.ok(result.roster.entries.some((entry) => entry.date === "2027-01-05"));
  assert.equal(result.validation.valid, true);
});
test("primary conflict causes are classified for manager review", () => {
  const data = makeWorkspace({ employeeCount: 5 });
  data.employees[1].weeklyOff = 1;
  data.employees[3].maxDaysPerWeek = 2;
  data.leaveRequests.push({ employeeId: "e1", status: "Approved", type: "Comp-off", startDate: "2027-01-04", endDate: "2027-01-04" });
  data.leaveRequests.push({ employeeId: "e5", status: "Approved", type: "Annual leave", startDate: "2027-01-04", endDate: "2027-01-04" });
  data.availability.push({ employeeId: "e3", date: "2027-01-05", status: "Unavailable" });
  const roster = {
    year: 2027,
    month: 0,
    entries: [
      { id: "comp-off", date: "2027-01-04", employeeId: "e1", brandId: "b1", processId: "p1" },
      { id: "weekly-off", date: "2027-01-04", employeeId: "e2", brandId: "b1", processId: "p1" },
      { id: "annual-leave", date: "2027-01-04", employeeId: "e5", brandId: "b1", processId: "p1" },
      { id: "unavailable", date: "2027-01-05", employeeId: "e3", brandId: "b1", processId: "p1" },
      { id: "work-1", date: "2027-01-04", employeeId: "e4", brandId: "b1", processId: "p1" },
      { id: "work-2", date: "2027-01-05", employeeId: "e4", brandId: "b1", processId: "p1" },
      { id: "work-3", date: "2027-01-06", employeeId: "e4", brandId: "b1", processId: "p1" },
    ],
  };
  const validation = validateRoster(roster, data);
  const types = new Set(validation.conflicts.map((item) => item.type));
  assert.ok(types.has("Comp-off conflict"));
  assert.ok(types.has("Approved leave conflict"));
  assert.ok(types.has("Weekly-off conflict"));
  assert.ok(types.has("Availability conflict"));
  assert.ok(types.has("Maximum workload violation"));
  assert.ok(validation.conflicts.every((item) => item.resolutionStatus === "Open" || item.resolutionStatus === "Informational"));
});
test("active pods require an active lead from the same pod", () => {
  const data = makeWorkspace({ employeeCount: 1 });
  data.employees[0].podId = "pod-1";
  data.pods = [{ id: "pod-1", name: "Pod One", active: true }];
  const withoutLead = generateRoster(data, 2027, 0);
  assert.equal(withoutLead.validation.valid, false);
  assert.ok(withoutLead.validation.conflicts.some((item) => item.type === "Missing Pod Lead" && item.podId === "pod-1"));

  data.pods[0].leadEmployeeId = "e1";
  const withLead = generateRoster(data, 2027, 0);
  assert.equal(withLead.validation.conflicts.some((item) => item.type === "Missing Pod Lead"), false);
});

test("coverage suggestions include skilled employees in a brand pod before assignment approval", () => {
  const data = makeWorkspace({ employeeCount: 2, assignments: [] });
  data.brands[0].podIds = ["pod-1"];
  data.employees.forEach((employee) => { employee.podId = "pod-1"; });
  data.roster = { entries: [] };

  const candidates = findReplacementResources(data, {
    date: "2027-01-04",
    employeeId: "",
    brandId: "b1",
    processId: "p1",
  });

  assert.deepEqual(candidates.map((employee) => employee.id), ["e1", "e2"]);
});

test("leave coverage check allows a safe replacement and rejects an uncovered shift", () => {
  const coveredData = makeWorkspace({ employeeCount: 2 });
  const coveredRoster = generateRoster(coveredData, 2027, 0).roster;
  coveredData.roster = coveredRoster;
  const scheduledEmployee = coveredRoster.entries[0].employeeId;
  const covered = checkLeaveCoverage(coveredData, scheduledEmployee, coveredRoster.entries[0].date, coveredRoster.entries[0].date);
  assert.equal(covered.covered, true);
  assert.equal(covered.affectedEntries.length, 1);

  const uncoveredData = makeWorkspace({ employeeCount: 1 });
  const uncoveredRoster = generateRoster(uncoveredData, 2027, 0).roster;
  uncoveredData.roster = uncoveredRoster;
  const alone = checkLeaveCoverage(uncoveredData, uncoveredRoster.entries[0].employeeId, uncoveredRoster.entries[0].date, uncoveredRoster.entries[0].date);
  assert.equal(alone.covered, false);
  assert.equal(alone.uncovered.length, 1);
});

test("coverage gap explanation identifies missing skills and linked workforce shortage", () => {
  const data = makeWorkspace({ employeeCount: 2 });
  const gap = { date: "2027-01-04", brandId: "b1", processId: "p1", minimumStaff: 3, assigned: 0, missing: 3 };
  data.employees.forEach((employee) => { employee.skills = ["p2"]; });
  assert.match(explainCoverageGap(data, gap), /No active employee has the .* skill/);

  data.employees.forEach((employee) => { employee.skills = ["p1"]; });
  data.brands[0].podIds = ["pod-1"];
  data.employees.forEach((employee) => { employee.podId = "pod-1"; });
  assert.match(explainCoverageGap(data, gap), /Only 2 active employee\(s\).*daily target is 3/);
});
