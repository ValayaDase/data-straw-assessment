"use client";

import { CalendarDays, Clock3, MapPin } from "lucide-react";
import { useState } from "react";
import { useAppData } from "@/components/app-provider";
import { Initials, PageHeader, StatusBadge } from "@/components/ui/page-header";

const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function MySchedulePage() {
  const { data, updateOwnPreferences } = useAppData();
  const employee = data.employees[0];
  const [preferredDays, setPreferredDays] = useState(employee?.preferredDaysOff || []);
  const [preferenceMessage, setPreferenceMessage] = useState("");
  if (!employee) return <div className="panel empty-table">No employee profile is linked to your account. Contact an administrator.</div>;
  const today = dateKey(new Date());
  const published = data.roster.status === "Published";
  const entries = published
    ? data.roster.entries.filter((entry) => entry.employeeId === employee.id && entry.date >= today).sort((left, right) => left.date.localeCompare(right.date)).slice(0, 20)
    : [];
  const leaveCount = data.leaveRequests.filter((leave) => leave.status === "Approved").length;
  const weeklyOff = weekdayNames[employee.weeklyOff];
  const teamProcesses = data.processes.filter((process) => employee.skills.includes(process.id));

  async function savePreferences(event) {
    event.preventDefault();
    const saved = await updateOwnPreferences(employee.id, { preferredDaysOff: preferredDays });
    setPreferenceMessage(saved ? "Your availability preferences were saved." : "Your preferences could not be saved.");
  }

  return <>
    <PageHeader eyebrow="MY WORKSPACE" title={`Hello, ${employee.name.split(" ")[0]}`} description="Your upcoming shifts, team, and time away." action={<StatusBadge tone={published ? "green" : "amber"}>{published ? "Roster published" : "Roster not published"}</StatusBadge>} />
    <div className="employee-metrics"><article className="panel"><span className="employee-metric-icon"><CalendarDays size={18}/></span><small>Weekly day off</small><strong>{weeklyOff}</strong></article><article className="panel"><span className="employee-metric-icon"><Clock3 size={18}/></span><small>Upcoming assignments</small><strong>{entries.length}</strong></article><article className="panel"><span className="employee-metric-icon"><MapPin size={18}/></span><small>Assigned brands</small><strong>{data.brands.length}</strong></article></div>
    <section className="panel table-panel employee-shifts"><div className="table-toolbar"><div><strong>Upcoming schedule</strong><p>Only published assignments are shown here.</p></div><StatusBadge tone={published ? "green" : "amber"}>{data.roster.status}</StatusBadge></div>{entries.length===0?<div className="empty-table">{published?"You have no upcoming assignments in this roster.":"Your manager has not published this roster yet."}</div>:<div className="employee-shift-list">{entries.map((entry)=>{const brand=data.brands.find((item)=>item.id===entry.brandId);const process=data.processes.find((item)=>item.id===entry.processId);return <article className="employee-shift" key={entry.id}><div className="shift-date"><strong>{new Intl.DateTimeFormat("en",{day:"2-digit"}).format(new Date(`${entry.date}T12:00:00`))}</strong><small>{new Intl.DateTimeFormat("en",{month:"short",weekday:"short"}).format(new Date(`${entry.date}T12:00:00`))}</small></div><Initials name={brand?.name||"Brand"} color={brand?.color||"blue"}/><div className="shift-details"><strong>{brand?.name||"Brand"}</strong><small>{process?.name||"Process"}</small></div><StatusBadge tone="green">Scheduled</StatusBadge></article>})}</div>}</section>
    <section className="employee-profile-grid">
      <article className="panel employee-profile-card"><div className="section-heading"><div><h2>My brands and processes</h2><p>Your current work assignments</p></div></div>{data.brands.length===0?<div className="empty-table">No brands are assigned yet.</div>:data.brands.map((brand)=><div className="employee-profile-row" key={brand.id}><strong>{brand.name}</strong><span>{brand.processes.filter((id)=>teamProcesses.some((process)=>process.id===id)).map((id)=>teamProcesses.find((process)=>process.id===id)?.name).filter(Boolean).join(", ")||"No process assigned"}</span></div>)}</article>
      <article className="panel employee-profile-card"><div className="section-heading"><div><h2>Upcoming holidays</h2><p>Workspace calendar dates</p></div></div>{data.publicHolidays.filter((holiday)=>holiday.date>=today).sort((left,right)=>left.date.localeCompare(right.date)).slice(0,5).map((holiday)=><div className="employee-profile-row" key={holiday.id}><strong>{holiday.name}</strong><span>{holiday.date}</span></div>)}{data.publicHolidays.filter((holiday)=>holiday.date>=today).length===0&&<div className="empty-table">No upcoming holidays are set.</div>}</article>
    </section>
    <form className="panel employee-preferences" onSubmit={savePreferences}><div className="section-heading"><div><h2>Availability preferences</h2><p>Choose preferred days off. Scheduling preferences are considered when available.</p></div></div><fieldset className="process-choice"><legend>Preferred days off</legend>{weekdayNames.map((day,index)=><label key={day}><input type="checkbox" checked={preferredDays.includes(index)} onChange={(event)=>setPreferredDays((current)=>event.target.checked?[...current,index]:current.filter((item)=>item!==index))}/>{day}</label>)}</fieldset><div className="employee-preferences-actions"><button className="button button-primary" type="submit">Save preferences</button>{preferenceMessage&&<span role="status">{preferenceMessage}</span>}</div></form>
    <section className="panel employee-leave-summary"><div><strong>Time off</strong><p>{leaveCount} approved request{leaveCount===1?"":"s"} on file.</p></div><a className="button button-secondary" href="/my-leaves">View or request time off</a></section>
  </>;
}
