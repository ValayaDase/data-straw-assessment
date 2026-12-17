import { Suspense } from "react";
import { io } from "next/cache";
import AppShell from "@/components/app-shell";
import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";

export const instant = false;

async function AuthorizedDashboard({ children }) {
  await io();
  const user = await getAuthorizedUser();
  if (!user) redirect("/login");
  if (user.role === "Employee") redirect("/my-schedule");
  if (!["Super Admin", "Operations Manager", "Pod Lead"].includes(user.role)) redirect("/unauthorized");
  return <AppShell user={user}>{children}</AppShell>;
}

export default function DashboardLayout({ children }) {
  return <Suspense fallback={<div className="workspace-loading"><p>Checking your access…</p></div>}><AuthorizedDashboard>{children}</AuthorizedDashboard></Suspense>;
}
