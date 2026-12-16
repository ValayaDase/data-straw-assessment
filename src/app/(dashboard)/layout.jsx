import AppShell from "@/components/app-shell";
import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";

export const instant = false;

export default async function DashboardLayout({ children }) {
  const user = await getAuthorizedUser();
  if (!user) redirect("/login");
  if (user.role === "Employee") redirect("/my-schedule");
  if (!["Super Admin", "Operations Manager", "Pod Lead"].includes(user.role)) redirect("/unauthorized");
  return <AppShell user={user}>{children}</AppShell>;
}
