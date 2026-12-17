"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  Activity, ArrowUpRight, Bell, Bot, BriefcaseBusiness, CalendarDays,
  ChartNoAxesCombined, ChevronDown, CircleHelp, ClipboardList, Clock3,
  Command, FileClock, LayoutDashboard, ListChecks, Menu, Search, Settings,
  Users, X,
} from "lucide-react";
import { useState } from "react";
import { AppProvider, useAppData } from "@/components/app-provider";
import { validateRoster } from "@/scheduler";
import { getRoleColorClass } from "@/lib/role-colors";

const navigation = [
  { label: "Overview", items: [{ name: "Dashboard", href: "/dashboard", icon: LayoutDashboard }] },
  { label: "Workforce", items: [
    { name: "Employees", href: "/employees", icon: Users },
    { name: "Brands & processes", href: "/brands", icon: BriefcaseBusiness },
    { name: "Pods & assignments", href: "/assignments", icon: ClipboardList },
    { name: "Availability", href: "/availability", icon: Clock3 },
    { name: "Leave requests", href: "/leaves", icon: CalendarDays },
  ] },
  { label: "Planning", items: [
    { name: "Monthly roster", href: "/roster", icon: ListChecks },
    { name: "Conflicts", href: "/conflicts", icon: Activity },
    { name: "AI assistant", href: "/ai-assistant", icon: Bot },
  ] },
  { label: "Manage", items: [
    { name: "Analytics", href: "/analytics", icon: ChartNoAxesCombined },
    { name: "Audit history", href: "/audit-logs", icon: FileClock },
    { name: "Settings", href: "/settings", icon: Settings },
  ] },
];

function Sidebar({ closeMenu }) {
  const pathname = usePathname();
  const { data, user } = useAppData();
  const pendingLeaves = data.leaveRequests.filter((leave) => leave.status === "Pending").length;
  const validation = validateRoster(data.roster, data);
  const conflictCount = validation.gaps.length + validation.errors.length;
  const podLeadPages = new Set(["/dashboard", "/employees", "/assignments", "/availability", "/leaves", "/roster", "/conflicts"]);
  const visibleNavigation = user.role === "Pod Lead"
    ? navigation.map((group) => ({ ...group, items: group.items.filter((item) => podLeadPages.has(item.href)) })).filter((group) => group.items.length)
    : navigation;

  return (
    <aside className="sidebar">
      <Link href="/dashboard" className="brand-lockup" onClick={closeMenu}>
        <span className="brand-mark">d</span>
        <span className="brand-name">datastraw<span>.</span></span>
      </Link>
      <button className="workspace-picker">
        <span className="workspace-avatar">DS</span>
        <span className="workspace-text"><strong>DataStraw</strong><small>Roster workspace</small></span>
        <ChevronDown size={15} />
      </button>
      <nav className="side-navigation">
        {visibleNavigation.map((group) => (
          <div className="nav-group" key={group.label}>
            <p className="nav-label">{group.label}</p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  className={`nav-link ${active ? "active" : ""}`}
                  href={item.href}
                  key={item.href}
                  onClick={closeMenu}
                >
                  <Icon size={17} strokeWidth={1.8} />
                  <span>{item.name}</span>
                  {item.href === "/leaves" && pendingLeaves > 0 && <small>{pendingLeaves}</small>}
                  {item.href === "/conflicts" && conflictCount > 0 && <small>{conflictCount > 99 ? "99+" : conflictCount}</small>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="help-card">
          <span className="help-icon"><CircleHelp size={17} /></span>
          <strong>Need a hand?</strong>
          <p>Visit the roster guide to get started.</p>
          <a href="#help">Open guide <ArrowUpRight size={13} /></a>
        </div>
        <button className="profile-button" onClick={() => signOut({ callbackUrl: "/login" })} aria-label={`Sign out ${user.name}`}>
          <span className={`avatar ${getRoleColorClass(user.role)}`}>{user.name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span>
          <span className="profile-copy"><strong>{user.name}</strong><small className={`role-label ${getRoleColorClass(user.role)}`}>{user.role}</small></span>
          <ChevronDown size={15} />
        </button>
      </div>
    </aside>
  );
}

function Topbar({ onMenu }) {
  const { user, data } = useAppData();
  const unreadNotifications = data.notifications.filter((notification) => !notification.read).length;
  return (
    <header className="topbar">
      <button className="mobile-menu icon-button" onClick={onMenu} aria-label="Open menu"><Menu size={19} /></button>
      <div className="crumb"><span>Workspace</span><span className="crumb-divider">/</span><strong>Operations</strong></div>
      <div className="topbar-actions">
        <label className="search-box"><Search size={16} /><input placeholder="Search anything..." /><kbd><Command size={11} /> K</kbd></label>
        <button className="icon-button" aria-label={unreadNotifications ? `${unreadNotifications} unread notifications` : "No unread notifications"}><Bell size={18} />{unreadNotifications>0&&<i />}</button>
        <span className="topbar-divider" />
        <span className={`avatar top-avatar ${getRoleColorClass(user.role)}`} aria-label={`${user.name}, ${user.role}`}>{user.name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span>
      </div>
    </header>
  );
}

function SaveNotice() {
  const { saveError } = useAppData();
  if (!saveError) return null;
  return <div className="save-notice">{saveError}</div>;
}

export default function AppShell({ children, user }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <AppProvider user={user}>
      <div className={`app-frame ${getRoleColorClass(user.role)}`}>
        <div className={`mobile-overlay ${menuOpen ? "show" : ""}`} onClick={() => setMenuOpen(false)} />
        <div className={`sidebar-wrap ${menuOpen ? "menu-open" : ""}`}>
          <Sidebar closeMenu={() => setMenuOpen(false)} />
          <button className="mobile-close icon-button" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={19} /></button>
        </div>
        <div className="main-column">
          <Topbar onMenu={() => setMenuOpen(true)} />
          <SaveNotice />
          <main className="page-content">{children}</main>
        </div>
      </div>
    </AppProvider>
  );
}
