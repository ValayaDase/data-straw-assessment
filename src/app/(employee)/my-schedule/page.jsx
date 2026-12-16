"use client";

import { CalendarDays, Clock3, MapPin } from "lucide-react";
import { useAppData } from "@/components/app-provider";
import { Initials, PageHeader, StatusBadge } from "@/components/ui/page-header";

const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function MySchedulePage() {
  const { data } = useAppData();
  const employee = data.employees[0];
  if (!employee) return <div className="panel empty-table">No employee profile is linked to your account. Contact an administrator.</div>;
  const today = dateKey(new Date());
  const published = data.roster.status === "Published";
  const entries = published
    ? data.roster.entries.filter((entry) => entry.employeeId === employee.id && entry.date >= today).sort((left, right) => left.date.localeCompare(right.date)).slice(0, 20)
    : [];
  const leaveCount = data.leaveRequests.filter((leave) => leave.status === "Approved").length;
  const weeklyOff = weekdayNames[employee.weeklyOff];

  return <>
    <PageHeader eyebrow="MY WORKSPACE" title={`Hello, ${employee.name.split(" ")[0]}`} description="Your upcoming shifts, team, and time away." action={<StatusBadge tone={published ? "green" : "amber"}>{published ? "Roster published" : "Roster not published"}</StatusBadge>} />
    <div className="employee-metrics"><article className="panel"><span className="employee-metric-icon"><CalendarDays size={18}/></span><small>Weekly day off</small><strong>{weeklyOff}</strong></article><article className="panel"><span className="employee-metric-icon"><Clock3 size={18}/></span><small>Upcoming assignments</small><strong>{entries.length}</strong></article><article className="panel"><span className="employee-metric-icon"><MapPin size={18}/></span><small>Assigned brands</small><strong>{data.brands.length}</strong></article></div>
    <section className="panel table-panel employee-shifts"><div className="table-toolbar"><div><strong>Upcoming schedule</strong><p>Only published assignments are shown here.</p></div><StatusBadge tone={published ? "green" : "amber"}>{data.roster.status}</StatusBadge></div>{entries.length===0?<div className="empty-table">{published?"You have no upcoming assignments in this roster.":"Your manager has not published this roster yet."}</div>:<div className="employee-shift-list">{entries.map((entry)=>{const brand=data.brands.find((item)=>item.id===entry.brandId);const process=data.processes.find((item)=>item.id===entry.processId);return <article className="employee-shift" key={entry.id}><div className="shift-date"><strong>{new Intl.DateTimeFormat("en",{day:"2-digit"}).format(new Date(`${entry.date}T12:00:00`))}</strong><small>{new Intl.DateTimeFormat("en",{month:"short",weekday:"short"}).format(new Date(`${entry.date}T12:00:00`))}</small></div><Initials name={brand?.name||"Brand"} color={brand?.color||"blue"}/><div className="shift-details"><strong>{brand?.name||"Brand"}</strong><small>{process?.name||"Process"}</small></div><StatusBadge tone="green">Scheduled</StatusBadge></article>})}</div>}</section>
    <section className="panel employee-leave-summary"><div><strong>Time off</strong><p>{leaveCount} approved request{leaveCount===1?"":"s"} on file.</p></div><a className="button button-secondary" href="/my-leaves">View or request time off</a></section>
  </>;
}
