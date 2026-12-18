"use client";

import { useMemo, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/react/daygrid";
import interactionPlugin from "@fullcalendar/react/interaction";
import { CalendarDays, Check, Download, FileCheck2, Sparkles } from "lucide-react";
import { useAppData } from "@/components/app-provider";
import { Initials, PageHeader, StatusBadge } from "@/components/ui/page-header";
import { validateRoster } from "@/scheduler";
import "@fullcalendar/react/skeleton.css";

const monthOptions = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default function RosterPage() {
  const { data, user, generateMonthlyRoster, resolveRosterConflict, publishRoster, addAuditLog } = useAppData();
  const canManageRoster = ["Super Admin", "Operations Manager"].includes(user?.role);
  const [year, setYear] = useState(data.roster.year || new Date().getFullYear());
  const [month, setMonth] = useState(data.roster.month ?? new Date().getMonth());
  const yearOptions = Array.from({ length: 7 }, (_, index) => new Date().getFullYear() - 2 + index);
  const [view, setView] = useState("calendar");
  const [generating, setGenerating] = useState(false);
  const roster = data.roster;
  const rosterGenerated = roster.status !== "Not generated";
  const validation = validateRoster(roster, data);

  async function generate() {
    setGenerating(true);
    try {
      const result = await generateMonthlyRoster(year, month);
      if (result.validation.gaps.length > 0) addAuditLog("Coverage gaps found", `${result.validation.gaps.length} requirements need a resource`);
    } catch {
      // The shared save notice shows the API error.
    } finally {
      setGenerating(false);
    }
  }

  async function publish() {
    if (!validation.valid) return;
    const publishedRoster = { ...roster, status: "Published" };
    if (await publishRoster(publishedRoster)) addAuditLog("Roster published", `${monthOptions[month]} ${year}`);
  }

  function getEligibleEmployees(entry) {
    const date = new Date(`${entry.date}T12:00:00`);
    const assignedToday = new Set(roster.entries.filter((item) => item.date === entry.date && item.id !== entry.id).map((item) => item.employeeId));
    const employees = data.assignments
      .filter((item) => item.active && item.brandId === entry.brandId && item.processIds.includes(entry.processId))
      .map((item) => data.employees.find((person) => person.id === item.employeeId))
      .filter((person) => person && person.status === "Active" && person.skills.includes(entry.processId)
        && !assignedToday.has(person.id) && person.weeklyOff !== date.getDay())
      .filter((person) => !data.leaveRequests.some((leave) => leave.employeeId === person.id && leave.status === "Approved" && entry.date >= leave.startDate && entry.date <= leave.endDate))
      .filter((person) => !data.availability.some((item) => item.employeeId === person.id && item.date === entry.date && item.status !== "Available"))
      .filter((person) => {
        const week = new Date(date);
        week.setDate(week.getDate() - week.getDay());
        const weekKey = week.toISOString().slice(0, 10);
        const scheduledDays = new Set(roster.entries
          .filter((item) => item.id !== entry.id && item.employeeId === person.id)
          .map((item) => item.date)
          .filter((dateKey) => {
            const scheduled = new Date(`${dateKey}T12:00:00`);
            scheduled.setDate(scheduled.getDate() - scheduled.getDay());
            return scheduled.toISOString().slice(0, 10) === weekKey;
          }));
        return scheduledDays.size < person.maxDaysPerWeek;
      });
    return employees;
  }

  async function reassignEntry(entryId, employeeId) {
    if (!employeeId || employeeId === roster.entries.find((entry) => entry.id === entryId)?.employeeId) return;
    const reason = window.prompt("Reason for this roster override (required):", "Adjusted assignment after manager review");
    if (reason === null || reason.trim().length < 5) return;
    const conflict = validation.conflicts.find((item) => item.relatedEntryIds.includes(entryId));
    await resolveRosterConflict({ ...(conflict ? { conflictId: conflict.id } : {}), entryId, employeeId, reason: reason.trim() });
  }

  const events = useMemo(() => roster.entries.map((entry) => {
    const employee = data.employees.find((person) => person.id === entry.employeeId);
    const brand = data.brands.find((item) => item.id === entry.brandId);
    const process = data.processes.find((item) => item.id === entry.processId);
    return { id: entry.id, title: `${employee?.name || "Team member"} · ${brand?.initials || ""} ${process?.shortName || ""}`, start: entry.date, backgroundColor: "#e8f3ec", borderColor: "#e8f3ec", textColor: "#47785e" };
  }), [roster.entries, data.employees, data.brands, data.processes]);

  const shownEntries = roster.entries.filter((entry) => entry.date.startsWith(`${year}-${String(month + 1).padStart(2, "0")}`));
  return <>
        <PageHeader eyebrow="PLANNING" title="Monthly roster" description="Review the coverage plan for your team." action={canManageRoster&&<button className="button button-primary" onClick={generate} disabled={generating}><Sparkles size={15} /> {generating?"Generating…":"Generate roster"}</button>} />
    <section className="panel roster-toolbar"><div className="roster-selectors"><span className="toolbar-icon"><CalendarDays size={17} /></span><select value={month} onChange={(event)=>setMonth(Number(event.target.value))}>{monthOptions.map((name,index)=><option key={name} value={index}>{name}</option>)}</select><select value={year} onChange={(event)=>setYear(Number(event.target.value))}>{yearOptions.map((option)=> <option key={option} value={option}>{option}</option>)}</select><span className="toolbar-count">{shownEntries.length} assignments</span></div><div className="roster-actions"><div className="view-switch"><button className={view==="calendar"?"selected":""} onClick={()=>setView("calendar")}>Calendar</button><button className={view==="list"?"selected":""} onClick={()=>setView("list")}>List</button></div><button className="button button-secondary" onClick={()=>window.print()}><Download size={14} /> Export</button>{canManageRoster&&<button className="button button-secondary" onClick={publish} disabled={!validation.valid||roster.entries.length===0||roster.status==="Published"}><FileCheck2 size={14} /> {roster.status==="Published"?"Published":"Publish roster"}</button>}</div></section>
    <section className="roster-status-row"><div className="panel roster-status"><div><span className="status-icon"><Check size={16}/></span><span><strong>{monthOptions[month]} {year} roster</strong><small>{roster.entries.length ? `Generated ${new Date(roster.generatedAt).toLocaleDateString()}` : "No draft yet. Generate one to get started."}</small></span></div><StatusBadge tone={roster.status==="Published"?"green":"amber"}>{roster.status}</StatusBadge></div><div className={`panel validation-card ${!rosterGenerated?"is-valid":validation.valid?"is-valid":"has-gaps"}`}><span className="validation-icon">{!rosterGenerated||validation.valid?<Check size={16}/>:<FileCheck2 size={16}/>}</span><span><strong>{!rosterGenerated?"Coverage not checked yet":validation.valid?"All checks passed":`${validation.gaps.length} coverage gaps`}</strong><small>{!rosterGenerated?`${validation.errors.length} configuration conflicts · Generate roster to check staffing`: `${validation.errors.length} conflicts · ${validation.gaps.length} staffing gaps`}</small></span></div></section>
    <section className="panel calendar-panel">{view==="calendar"?<FullCalendar key={`${year}-${month}`} plugins={[dayGridPlugin,interactionPlugin]} initialView="dayGridMonth" initialDate={`${year}-${String(month+1).padStart(2,"0")}-01`} events={events} height="auto" headerToolbar={{left:"prev,next today",center:"title",right:""}} fixedWeekCount={false} />:<div className="responsive-table"><table><thead><tr><th>Date</th><th>Employee</th><th>Brand</th><th>Process</th><th>Assignment</th><th>Source</th></tr></thead><tbody>{shownEntries.slice(0,300).map((entry)=>{const employee=data.employees.find((person)=>person.id===entry.employeeId);return <tr key={entry.id}><td>{entry.date}</td><td><div className="employee-cell"><Initials name={employee?.name||"?"}/><span><strong>{employee?.name||"Unknown"}</strong></span></div></td><td>{data.brands.find((brand)=>brand.id===entry.brandId)?.name}</td><td>{data.processes.find((process)=>process.id===entry.processId)?.name}</td><td>{canManageRoster?<select className="inline-select" value={entry.employeeId} onChange={(event)=>reassignEntry(entry.id,event.target.value)}>{getEligibleEmployees(entry).map((person)=><option key={person.id} value={person.id}>{person.name}</option>)}</select>:employee?.name||"—"}</td><td>{entry.source}</td></tr>})}</tbody></table></div>}</section>
    {!validation.valid&&roster.entries.length>0&&<p className="roster-hint">Review coverage gaps and conflicts before publishing. Drafts with unresolved hard constraints cannot be published.</p>}
  </>;
}
