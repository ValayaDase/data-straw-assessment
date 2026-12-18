import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";

export default async function DashboardRoleGuard({ blockedRoles = [], children }) {
  const user = await getAuthorizedUser();
  if (!user) redirect("/login");
  if (blockedRoles.includes(user.role)) redirect("/dashboard");
  return children;
}
