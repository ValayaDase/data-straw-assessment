import { findReplacementResources, validateRoster } from "@/scheduler";

export function getRosterSummary(data) {
  const roster = data.roster;
  const validation = validateRoster(roster, data);
  const totalNeeds = (roster.coverageNeeds || []).reduce((sum, need) => sum + need.minimumStaff, 0);
  const coverage = totalNeeds ? Math.round((roster.entries.length / totalNeeds) * 100) : 0;

  return {
    month: roster.month + 1,
    year: roster.year,
    status: roster.status,
    assignedShifts: roster.entries.length,
    coveragePercent: coverage,
    coverageGaps: validation.gaps.length,
    hardConflicts: validation.errors.length,
    activeEmployees: data.employees.filter((employee) => employee.status === "Active").length,
    brands: data.brands.length,
  };
}

export function getCoverageGaps(data) {
  const validation = validateRoster(data.roster, data);
  return validation.gaps.slice(0, 25).map((gap) => ({
    date: gap.date,
    brand: data.brands.find((brand) => brand.id === gap.brandId)?.name,
    process: data.processes.find((process) => process.id === gap.processId)?.name,
    minimum: gap.minimumStaff,
    assigned: gap.assigned,
    missing: gap.missing,
  }));
}

export function getBackupResources(data, brandId, processId, date) {
  const brand = data.brands.find((item) => item.id === brandId);
  if (!brand || !brand.processes.includes(processId)) return [];

  return findReplacementResources(data, { employeeId: "", brandId, processId, date }, [])
    .map((employee) => ({ name: employee.name, pod: data.pods.find((pod) => pod.id === employee.podId)?.name }));
}

export function getProcessBackups(data, processId, date) {
  const brands = data.brands.filter((brand) => brand.processes.includes(processId));
  return brands.map((brand) => ({
    brand: brand.name,
    resources: getBackupResources(data, brand.id, processId, date),
  })).filter((item) => item.resources.length > 0);
}
