"use client";

import { useState } from "react";
import { CalendarDays, Clock3 } from "lucide-react";
import { useAppData } from "@/components/app-provider";
import { Initials, PageHeader, StatusBadge } from "@/components/ui/page-header";
import { createClientId } from "@/lib/client-id";

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function AvailabilityPage() {
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const { data, user, updateEmployee, addAuditLog, addAvailability } = useAppData();
  const canAddAvailability = ["Super Admin", "Operations Manager"].includes(user?.role);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ employeeId: data.employees[0]?.id || "", date: todayKey, status: "Unavailable", note: "" });
  const employees = data.employees.filter((person) => person.name.toLowerCase().includes(search.toLowerCase()));

  function changeWeeklyOff(employee, value) {
    updateEmployee(employee.id, { weeklyOff: Number(value) });
    if (user?.role !== "Pod Lead") addAuditLog("Weekly off updated", `${employee.name} · ${days[Number(value)]}`);
  }

  function addTemporaryAvailability(event) {
    event.preventDefault();
    addAvailability({ id: createClientId("availability"), ...form });
    addAuditLog("Employee marked unavailable", `${data.employees.find((person)=>person.id===form.employeeId)?.name} · ${form.date}`);
    setShowForm(false);
  }

  return <>
    <PageHeader eyebrow="WORKFORCE" title="Availability" description="Weekly offs and approved time away are checked by the roster planner." action={canAddAvailability&&<button className="button button-primary" onClick={()=>setShowForm(!showForm)}><CalendarDays size={15}/> Add time away</button>} />
    {canAddAvailability&&showForm&&<form className="panel form-panel" onSubmit={addTemporaryAvailability}><div className="form-title"><Clock3 size={18}/><div><strong>Add temporary unavailability</strong><p>Unavailable time is applied to roster generation.</p></div></div><div className="form-grid"><label>Employee<select value={form.employeeId} onChange={(event)=>setForm({...form,employeeId:event.target.value})}>{data.employees.map((person)=><option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label>Date<input type="date" required value={form.date} onChange={(event)=>setForm({...form,date:event.target.value})}/></label><label>Type<select value={form.status} onChange={(event)=>setForm({...form,status:event.target.value})}><option value="Unavailable">Unavailable</option><option value="Comp-off">Comp-off</option></select></label><label>Note<input value={form.note} onChange={(event)=>setForm({...form,note:event.target.value})} placeholder="Optional note"/></label><button className="button button-primary form-submit" type="submit">Save availability</button></div></form>}
    <div className="metric-grid two-metrics"><article className="panel availability-intro"><span className="metric-icon blue"><Clock3 size={18} /></span><strong>Employee availability</strong><p>Weekly offs and approved leaves determine when a person can work. Each brand keeps its own operating calendar.</p></article><article className="panel availability-intro"><span className="metric-icon violet"><CalendarDays size={18} /></span><strong>{data.leaveRequests.filter((leave) => leave.status === "Approved" && leave.startDate <= todayKey && leave.endDate >= todayKey).length} people away today</strong><p>Approved leaves are automatically excluded from generated rosters and coverage checks.</p></article></div>
    <section className="panel table-panel"><div className="table-toolbar"><div><strong>Weekly availability</strong><p>Update an employee’s regular day off.</p></div><label className="table-search"><span>⌕</span><input value={search} onChange={(event)=>setSearch(event.target.value)} placeholder="Search employees" /></label></div><div className="responsive-table"><table><thead><tr><th>Employee</th><th>Pod</th><th>Weekly off</th><th>Today</th><th>Approved leave / temporary time away</th></tr></thead><tbody>{employees.map((person)=>{const pod=data.pods.find((item)=>item.id===person.podId);const away=person.weeklyOff===today.getDay();const leave=data.leaveRequests.find((item)=>item.employeeId===person.id&&item.status==="Approved"&&item.startDate<=todayKey&&item.endDate>=todayKey);const temporary=data.availability.find((item)=>item.employeeId===person.id&&item.date===todayKey);return <tr key={person.id}><td><div className="employee-cell"><Initials name={person.name}/><span><strong>{person.name}</strong><small>{person.email}</small></span></div></td><td>{pod?.name||"—"}</td><td>{["Super Admin","Operations Manager","Pod Lead"].includes(user?.role)?<select className="inline-select" value={person.weeklyOff} onChange={(event)=>changeWeeklyOff(person,event.target.value)}>{days.map((day,index)=><option key={day} value={index}>{day}</option>)}</select>:days[person.weeklyOff]}</td><td><StatusBadge tone={away||leave||temporary?"amber":"green"}>{leave?"On leave":temporary?temporary.status:away?"Weekly off":"Available"}</StatusBadge></td><td>{leave?`${leave.type} · ${leave.endDate}`:temporary?`${temporary.note||temporary.status}`:"—"}</td></tr>})}</tbody></table></div></section>
  </>;
}
