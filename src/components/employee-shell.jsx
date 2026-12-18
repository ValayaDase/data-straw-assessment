"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { CalendarDays, LayoutDashboard, LogOut, Menu, X } from "lucide-react";
import { useState } from "react";
import { AppProvider } from "@/components/app-provider";
import { getRoleColorClass } from "@/lib/role-colors";

const employeeLinks = [
  { name: "My dashboard", href: "/my-schedule", icon: LayoutDashboard },
  { name: "Time off", href: "/my-leaves", icon: CalendarDays },
];

function Portal({ children, user }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  return <div className={`employee-frame ${getRoleColorClass(user.role)}`}>
    <div className={`employee-overlay ${menuOpen ? "show" : ""}`} onClick={() => setMenuOpen(false)} />
    <aside className={`employee-sidebar ${menuOpen ? "open" : ""}`}>
      <div className="employee-brand-row"><Link href="/my-schedule" className="brand-lockup" onClick={() => setMenuOpen(false)}><span className="brand-mark">d</span><span className="brand-name">datastraw<span>.</span></span></Link><button className="employee-sidebar-close" onClick={() => setMenuOpen(false)} aria-label="Close navigation"><X size={18} /></button></div>
      <div className="employee-workspace-card"><span className="workspace-avatar">DS</span><span><strong>My workspace</strong><small>Employee portal</small></span></div>
      <nav className="employee-navigation" aria-label="Employee navigation">
        <p className="nav-label">MY WORKSPACE</p>
        {employeeLinks.map((item) => {
          const Icon = item.icon;
          return <Link key={item.href} href={item.href} className={`employee-nav-link ${pathname === item.href ? "active" : ""}`} onClick={() => setMenuOpen(false)}><Icon size={18} /><span>{item.name}</span></Link>;
        })}
      </nav>
      <div className="employee-sidebar-bottom">
        <div className="employee-sidebar-profile"><span className="employee-avatar">{user.name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span><span><strong>{user.name}</strong><small className={`role-label ${getRoleColorClass(user.role)}`}>{user.role}</small></span></div>
        <button className="employee-signout" onClick={() => signOut({ callbackUrl: "/login" })}><LogOut size={16} /> Sign out</button>
      </div>
    </aside>
    <div className="employee-main">
      <header className="employee-topbar">
        <button className="employee-menu-button" onClick={() => setMenuOpen(true)} aria-label="Open navigation" aria-expanded={menuOpen}><Menu size={20} /></button>
        <div className="employee-crumb"><span>Workspace</span><span>/</span><strong>{pathname === "/my-leaves" ? "Time off" : "Overview"}</strong></div>
        <span className="employee-topbar-user"><i /> {user.name}</span>
      </header>
      <main className="employee-content">{children}</main>
    </div>
  </div>;
}

export default function EmployeeShell({ children, user }) {
  return <AppProvider user={user}><Portal user={user}>{children}</Portal></AppProvider>;
}
