export function createEmptyWorkspace() {
  const today = new Date();

  return {
    employees: [],
    brands: [],
    processes: [],
    pods: [],
    assignments: [],
    workingRules: [],
    leaveRequests: [],
    availability: [],
    notifications: [],
    publicHolidays: [],
    auditLogs: [],
    schedulingConflicts: [],
    roster: {
      id: null,
      year: today.getFullYear(),
      month: today.getMonth(),
      status: "Not generated",
      generatedAt: null,
      entries: [],
      coverageNeeds: [],
    },
  };
}

export function getEmployeeName(data, employeeId) {
  return data.employees.find((employee) => employee.id === employeeId)?.name || "Unknown employee";
}
