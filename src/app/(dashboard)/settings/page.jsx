"use client";

import { useEffect, useState } from "react";
import { CalendarPlus } from "lucide-react";
import { useAppData } from "@/components/app-provider";
import { PageHeader, StatusBadge } from "@/components/ui/page-header";
import { createClientId } from "@/lib/client-id";

const dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function SettingsPage() {
  const { data, updateWorkingRule, addAuditLog, addHoliday } = useAppData();
  const [holidayName, setHolidayName] = useState("");
  const [holidayDate, setHolidayDate] = useState("");
  const [canManageUsers, setCanManageUsers] = useState(false);
  const [users, setUsers] = useState([]);
  const [userError, setUserError] = useState("");
  const [userForm, setUserForm] = useState({ name: "", email: "", password: "", role: "Operations Manager", podId: "", employeeId: "" });

  useEffect(() => {
    fetch("/api/admin/users")
      .then(async (response) => response.ok ? response.json() : null)
      .then((result) => {
        if (result) {
          setUsers(result.users);
          setCanManageUsers(true);
        }
      })
      .catch(() => {});
  }, []);
  function changeMinimum(brandId, value) {
    updateWorkingRule(brandId,{minimumStaff:Number(value)});
    addAuditLog("Minimum staffing changed",`${data.brands.find((brand)=>brand.id===brandId)?.name} · ${value} people`);
  }
  function toggleDay(brandId, day) {
    const rule = data.workingRules.find((item)=>item.brandId===brandId);
    const workingDays=rule.workingDays.includes(day)?rule.workingDays.filter((item)=>item!==day):[...rule.workingDays,day].sort();
    updateWorkingRule(brandId,{workingDays});
    addAuditLog("Working calendar changed",`${data.brands.find((brand)=>brand.id===brandId)?.name} · ${dayLabels[day]}`);
  }
  function saveHoliday(event) {
    event.preventDefault();
    const holiday = { id: createClientId("holiday"), name: holidayName.trim(), date: holidayDate, region: "All teams" };
    addHoliday(holiday);
    addAuditLog("Public holiday added", `${holiday.name} · ${holiday.date}`);
    setHolidayName("");
    setHolidayDate("");
  }
  async function createUser(event) {
    event.preventDefault();
    setUserError("");
    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(userForm),
    });
    const result = await response.json();
    if (!response.ok) {
      setUserError(result.error || "The account could not be created.");
      return;
    }
    setUsers((current) => [...current, result.user]);
    setUserForm({ name: "", email: "", password: "", role: "Operations Manager", podId: "", employeeId: "" });
  }
  return <>
    <PageHeader eyebrow="MANAGE" title="Working rules" description="Each brand has its own calendar and coverage target. Employee availability is managed separately." />
    <div className="settings-note"><strong>Keep calendars and people separate</strong><p>A brand calendar defines when work is required. Weekly offs and leave define when an employee is available. The scheduler checks both.</p></div>
    <div className="settings-list">{data.brands.map((brand)=>{const rule=data.workingRules.find((item)=>item.brandId===brand.id);return <section className="panel settings-card" key={brand.id}><div className="settings-brand"><span className={`brand-logo brand-${brand.color}`}>{brand.initials}</span><span><strong>{brand.name}</strong><small>{brand.calendar} · {brand.processes.length} processes</small></span></div><label className="coverage-setting">Minimum people per process<input type="number" min="1" max="20" value={rule?.minimumStaff||1} onChange={(event)=>changeMinimum(brand.id,event.target.value)}/></label><div className="days-setting"><span>Operating days</span><div>{dayLabels.map((day,index)=><button type="button" className={rule?.workingDays.includes(index)?"day-chip selected":"day-chip"} key={day} onClick={()=>toggleDay(brand.id,index)}>{day}</button>)}</div></div></section>})}</div>
    <section className="panel holiday-panel"><div className="section-heading"><div><h2>Public holidays</h2><p>These holidays close brands that do not run 365 days.</p></div></div><form className="holiday-form" onSubmit={saveHoliday}><label>Holiday name<input required value={holidayName} onChange={(event)=>setHolidayName(event.target.value)} placeholder="e.g. New Year’s Day"/></label><label>Date<input required type="date" value={holidayDate} onChange={(event)=>setHolidayDate(event.target.value)}/></label><button className="button button-primary" type="submit"><CalendarPlus size={14}/> Add holiday</button></form><div className="holiday-list">{data.publicHolidays.map((holiday)=><div key={holiday.id}><span>{holiday.name}</span><small>{holiday.date} · {holiday.region}</small></div>)}</div></section>
    {canManageUsers&&<section className="panel users-panel"><div className="section-heading"><div><h2>User access</h2><p>Only Super Admins can create and review accounts.</p></div></div><form className="user-form" onSubmit={createUser}><label>Name<input required minLength="2" value={userForm.name} onChange={(event)=>setUserForm({...userForm,name:event.target.value})}/></label><label>Email<input required type="email" value={userForm.email} onChange={(event)=>setUserForm({...userForm,email:event.target.value})}/></label><label>Temporary password<input required type="password" minLength="12" value={userForm.password} onChange={(event)=>setUserForm({...userForm,password:event.target.value})}/></label><label>Role<select value={userForm.role} onChange={(event)=>setUserForm({...userForm,role:event.target.value,employeeId:""})}><option>Operations Manager</option><option>Pod Lead</option><option>Employee</option><option>Super Admin</option></select></label>{userForm.role==="Employee"&&<label>Employee record<select required value={userForm.employeeId} onChange={(event)=>{const employee=data.employees.find((item)=>item.id===event.target.value);setUserForm({...userForm,employeeId:event.target.value,podId:employee?.podId||""});}}><option value="">Choose an employee</option>{data.employees.map((person)=><option key={person.id} value={person.id}>{person.name}</option>)}</select></label>}<label>Pod<select value={userForm.podId} onChange={(event)=>setUserForm({...userForm,podId:event.target.value})}><option value="">No pod</option>{data.pods.map((pod)=><option key={pod.id} value={pod.id}>{pod.name}</option>)}</select></label><button className="button button-primary" type="submit">Create account</button></form>{userError&&<p className="login-error">{userError}</p>}<div className="user-list">{users.map((user)=><div key={user.id}><strong>{user.name}</strong><small>{user.email}</small><span>{user.role}</span><StatusBadge tone={user.active?"green":"red"}>{user.active?"Active":"Inactive"}</StatusBadge></div>)}</div></section>}
  </>;
}
