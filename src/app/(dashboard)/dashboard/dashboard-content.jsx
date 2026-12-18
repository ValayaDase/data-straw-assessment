"use client";

import Link from "next/link";
import {
  ArrowRight, ArrowUpRight, Bot, CalendarCheck2, CalendarClock,
  CalendarDays, Check, ChevronRight, CircleAlert, Clock3, Sparkles, Users,
} from "lucide-react";
import { useAppData } from "@/components/app-provider";
import { Initials, MetricCard, PageHeader, SectionHeading, StatusBadge } from "@/components/ui/page-header";
import { getEmployeeName } from "@/lib/workspace-defaults";
import { validateRoster } from "@/scheduler";

function getTodayKey() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

export default function DashboardPage() {
  const { data, user, generateMonthlyRoster, addAuditLog } = useAppData();
  const todayKey = getTodayKey();
  const todayEntries = data.roster.entries.filter((entry) => entry.date === todayKey);
  const needs = data.roster.coverageNeeds || [];
  const todaysNeeds = needs.filter((item) => item.date === todayKey);
  const coveragePercent = todaysNeeds.length
    ? Math.min(100, Math.round((todayEntries.length / todaysNeeds.reduce((sum, item) => sum + item.minimumStaff, 0)) * 100))
    : null;
  const approvedLeaves = data.leaveRequests.filter((leave) => {
    return leave.status === "Approved" && leave.startDate <= todayKey && leave.endDate >= todayKey;
  });
  const pendingLeaves = data.leaveRequests.filter((leave) => leave.status === "Pending");
  const activeEmployees = data.employees.filter((person) => person.status === "Active").length;
  const validation = validateRoster(data.roster, data);
  const conflicts = validation.gaps.length + validation.errors.length;
  const today = new Date();
  const todayLabel = new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric" }).format(today);
  const dateLabel = new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric" }).format(today).toUpperCase();
  const dashboardDescription = user.role === "Super Admin"
    ? "System oversight: manage brands, processes, accounts, and final leave decisions."
    : user.role === "Operations Manager"
      ? "Daily operations: manage employees, assignments, availability, and roster plans."
      : `Team view: workforce and schedules for ${data.pods[0]?.name || "your pod"}.`;
  const canGenerateRoster = ["Super Admin", "Operations Manager"].includes(user.role);
  const isPodLead = user.role === "Pod Lead";

  async function makeRoster() {
    const now = new Date();
    try {
      const result = await generateMonthlyRoster(now.getFullYear(), now.getMonth());
      addAuditLog("Roster draft generated", `${result.roster.entries.length} assignments created`);
    } catch {
      // The shared save notice shows the API error.
    }
  }

  const activityBars = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - 6 + index);
    const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const requirements = data.roster.coverageNeeds.filter((item) => item.date === dateKey);
    const assigned = data.roster.entries.filter((item) => item.date === dateKey).length;
    const required = requirements.reduce((sum, item) => sum + item.minimumStaff, 0);
    return {
      day: new Intl.DateTimeFormat("en", { weekday: "short" }).format(date),
      value: required ? Math.min(100, Math.round((assigned / required) * 100)) : 0,
      hasData: required > 0,
    };
  });

  return (
    <>
      <PageHeader
        eyebrow={dateLabel}
        title={`Welcome, ${user.name.split(" ")[0]}`}
        description={dashboardDescription}
        action={canGenerateRoster && <button className="button button-primary" onClick={makeRoster}><Sparkles size={16} /> Generate roster</button>}
      />

      {user.role === "Super Admin" && data.pods.length === 0 && data.processes.length === 0 && <section className="panel setup-guide"><strong>Set up your workspace</strong><p>Add a pod and process first. Then create brands and employees, connect them with assignments, and generate a roster.</p><div><Link href="/assignments" className="button button-secondary">Add a pod</Link><Link href="/brands" className="button button-secondary">Add a process</Link><Link href="/employees" className="button button-secondary">Add employees</Link></div></section>}

      <div className="metric-grid">
        <MetricCard label="Team members" value={data.employees.length} note={`${activeEmployees} active across ${data.pods.length} pods`} icon={Users} tone="blue" />
        <MetricCard label="Today’s coverage" value={coveragePercent === null ? "—" : `${coveragePercent}%`} note={coveragePercent === null ? "Generate a roster to see coverage" : `${todayEntries.length} assignments scheduled`} icon={CalendarCheck2} tone="green" />
        <MetricCard label="On leave today" value={approvedLeaves.length} note="Approved time off" icon={CalendarClock} tone="violet" />
        <MetricCard label="Open conflicts" value={conflicts} note={conflicts ? "Need your attention" : "No open hard conflicts"} icon={CircleAlert} tone="amber" />
      </div>

      <div className="dashboard-grid">
        <section className="panel coverage-panel">
          <SectionHeading title={isPodLead ? "Team coverage" : "Coverage overview"} detail={isPodLead ? "Coverage across brands linked to your pod" : "Staffing across your active brands"} action={<Link href={isPodLead ? "/roster" : "/analytics"} className="text-link">{isPodLead ? "View team roster" : "View analytics"} <ArrowRight size={14} /></Link>} />
          <div className="coverage-summary">
            <div className="coverage-number"><strong>{coveragePercent === null ? "—" : `${coveragePercent}%`}</strong><span>overall coverage</span></div>
            <div className="coverage-legend"><span><i className="legend-dot covered" />Covered</span><span><i className="legend-dot gap" />Needs attention</span></div>
          </div>
          {data.roster.coverageNeeds.length === 0 ? <div className="empty-table">No roster coverage data yet. Generate a roster to see actual coverage.</div> : <div className="coverage-chart" aria-label="Coverage for the last seven days">
            {activityBars.map((bar) => (
              <div className="chart-column" key={bar.day}>
                <span className="chart-value">{bar.hasData ? `${bar.value}%` : "—"}</span>
                <div className="chart-track"><div className="chart-bar" style={{ height: `${bar.value}%` }} /></div>
                <span className="chart-day">{bar.day}</span>
              </div>
            ))}
          </div>}
          <div className="chart-footer"><span><i className="legend-dot covered" />Coverage rate</span><span>Last 7 days <ChevronRight size={13} /></span></div>
        </section>

        <section className="panel today-panel">
          <SectionHeading title="Today at a glance" detail={todayLabel} action={<Link href="/roster" className="round-action" aria-label="Open roster"><ArrowUpRight size={15} /></Link>} />
          <div className="today-stats">
            <div><span className="today-stat-icon blue"><Users size={15} /></span><span>Scheduled today</span><strong>{todayEntries.length || "—"}</strong></div>
            <div><span className="today-stat-icon violet"><CalendarDays size={15} /></span><span>On approved leave</span><strong>{approvedLeaves.length}</strong></div>
            <div><span className="today-stat-icon amber"><Clock3 size={15} /></span><span>Pending requests</span><strong>{pendingLeaves.length}</strong></div>
          </div>
          <div className="panel-divider" />
          <div className="today-footer"><span>Roster status</span><StatusBadge tone={data.roster.status === "Published" ? "green" : "amber"}>{data.roster.status}</StatusBadge></div>
          <Link href="/roster" className="button button-secondary today-link">Open today’s roster <ArrowRight size={15} /></Link>
        </section>

        <section className="panel workload-panel">
          <SectionHeading title={isPodLead ? "Pod workload" : "Brand workload"} detail={isPodLead ? "Work assigned to your team" : "Coverage by active brand"} action={<Link href={isPodLead ? "/assignments" : "/brands"} className="text-link">{isPodLead ? "Team assignments" : "All brands"} <ArrowRight size={14} /></Link>} />
          <div className="workload-table">
            <div className="workload-header"><span>Brand</span><span>Processes</span><span>Team</span><span>Coverage</span></div>
            {data.brands.slice(0, 5).map((brand) => {
              const brandNeeds = data.roster.coverageNeeds.filter((item) => item.brandId === brand.id);
              const required = brandNeeds.reduce((sum, item) => sum + item.minimumStaff, 0);
              const assigned = data.roster.entries.filter((item) => item.brandId === brand.id).length;
              const ratio = required ? Math.min(100, Math.round((assigned / required) * 100)) : null;
              return (
                <div className="workload-row" key={brand.id}>
                  <div className="brand-cell"><span className={`brand-logo brand-${brand.color}`}>{brand.initials}</span><strong>{brand.name}</strong></div>
                  <span className="muted-cell">{brand.processes.length} processes</span>
                  <span className="mini-avatars">{data.employees.filter((person) => (person.brandIds || []).includes(brand.id)).slice(0, 3).map((person) => <Initials key={person.id} name={person.name} color={brand.color} size="small" />)}</span>
                  <span className="coverage-cell"><i><b style={{ width: `${ratio || 0}%` }} /></i><small>{ratio === null ? "—" : `${ratio}%`}</small></span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="panel activity-panel">
          <SectionHeading title="Needs your attention" detail="A few things to review" />
          <div className="attention-list">
            {pendingLeaves.slice(0, 2).map((leave) => (
              <Link href="/leaves" className="attention-item" key={leave.id}>
                <span className="attention-icon violet"><CalendarDays size={16} /></span>
                <span className="attention-copy"><strong>{getEmployeeName(data, leave.employeeId)} requested time off</strong><small>{leave.type} · {leave.startDate} to {leave.endDate}</small></span>
                <ChevronRight size={15} />
              </Link>
            ))}
            {conflicts > 0 && (
              <Link href="/conflicts" className="attention-item">
                <span className="attention-icon amber"><CircleAlert size={16} /></span>
                <span className="attention-copy"><strong>Roster has coverage gaps</strong><small>{conflicts} assignments need review</small></span>
                <ChevronRight size={15} />
              </Link>
            )}
            {pendingLeaves.length === 0 && conflicts === 0 && <p className="all-clear"><Check size={16} /> No pending leave or roster conflicts.</p>}
          </div>
          <Link href="/conflicts" className="attention-link">View all items <ArrowRight size={14} /></Link>
        </section>
      </div>

      <div className="bottom-callout">
        <div className="callout-icon"><Bot size={19} /></div>
        <div><strong>{isPodLead ? "Keep your team schedule on track" : "Let AI help you plan"}</strong><p>{isPodLead ? "Review coverage or report a scheduling issue to Operations." : "Ask for coverage suggestions, find a backup, or review a scheduling change."}</p></div>
        <Link className="button button-dark" href={isPodLead ? "/conflicts" : "/ai-assistant"}>{isPodLead ? "Review team conflicts" : "Talk to your assistant"} <ArrowRight size={15} /></Link>
      </div>
    </>
  );
}
