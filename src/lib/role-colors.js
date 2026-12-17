const roleColors = {
  "Super Admin": "role-super-admin",
  "Operations Manager": "role-operations-manager",
  "Pod Lead": "role-pod-lead",
  Employee: "role-employee",
};

export function getRoleColorClass(role) {
  return roleColors[role] || "role-employee";
}
