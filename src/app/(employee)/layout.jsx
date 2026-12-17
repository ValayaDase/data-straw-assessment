import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import EmployeeShell from "@/components/employee-shell";
import { getAuthorizedUser } from "@/lib/auth";

export const instant = false;

async function AuthorizedEmployee({ children }) {
  await io();
  const user = await getAuthorizedUser();
  if (!user) redirect("/login");
  if (user.role !== "Employee" || !user.employeeId) redirect("/dashboard");
  return <EmployeeShell user={user}>{children}</EmployeeShell>;
}

export default function EmployeeLayout({ children }) {
  return <Suspense fallback={<div className="workspace-loading"><p>Checking your access…</p></div>}><AuthorizedEmployee>{children}</AuthorizedEmployee></Suspense>;
}
