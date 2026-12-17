"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import { usePathname } from "next/navigation";
import { AppProvider } from "@/components/app-provider";
import { getRoleColorClass } from "@/lib/role-colors";

export default function EmployeeShell({ children, user }) {
  const pathname = usePathname();
  return (
    <AppProvider user={user}>
      <div className={`employee-frame ${getRoleColorClass(user.role)}`}>
        <header className="employee-topbar">
          <Link href="/my-schedule" className="brand-lockup"><span className="brand-mark">d</span><span className="brand-name">datastraw<span>.</span></span></Link>
          <nav><Link className={pathname === "/my-schedule" ? "active" : ""} href="/my-schedule">My schedule</Link><Link className={pathname === "/my-leaves" ? "active" : ""} href="/my-leaves">Time off</Link></nav>
          <div className="employee-account"><span>{user.name}<small className={`role-label ${getRoleColorClass(user.role)}`}>{user.role}</small></span><button onClick={() => signOut({ callbackUrl: "/login" })}>Sign out</button></div>
        </header>
        <main className="employee-content">{children}</main>
      </div>
    </AppProvider>
  );
}
