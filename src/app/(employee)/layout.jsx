import { redirect } from "next/navigation";
import EmployeeShell from "@/components/employee-shell";
import { getAuthorizedUser } from "@/lib/auth";

export const instant = false;

export default async function EmployeeLayout({ children }) {
  const user = await getAuthorizedUser();
  if (!user) redirect("/login");
  if (user.role !== "Employee" || !user.employeeId) redirect("/dashboard");
  return <EmployeeShell user={user}>{children}</EmployeeShell>;
}
