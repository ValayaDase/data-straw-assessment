import PageClient from "./page-client";
import DashboardRoleGuard from "@/components/dashboard-role-guard";

export const instant = false;

export default function Page() {
  return <DashboardRoleGuard blockedRoles={["Pod Lead"]}><PageClient /></DashboardRoleGuard>;
}
