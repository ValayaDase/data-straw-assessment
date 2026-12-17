"use client";

import { useEffect, useState } from "react";
import { CalendarPlus } from "lucide-react";
import { useAppData } from "@/components/app-provider";
import { PageHeader, StatusBadge } from "@/components/ui/page-header";
import { createClientId } from "@/lib/client-id";
import { getRoleColorClass } from "@/lib/role-colors";

const dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function SettingsPage() {
  const { data, user, updateWorkingRule, addAuditLog, addHoliday } = useAppData();
  const [holidayName, setHolidayName] = useState("");
  const [holidayDate, setHolidayDate] = useState("");
  const [canManageUsers, setCanManageUsers] = useState(user?.role === "Super Admin");
  const [users, setUsers] = useState([]);
  const [userError, setUserError] = useState("");
  const [userForm, setUserForm] = useState({ name: "", email: "", password: "", role: "Operations Manager", podId: "", employeeId: "" });

  useEffect(() => {
    if (user?.role !== "Super Admin") return;
    fetch("/api/admin/users")
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load user access.");
        return result;
      })
      .then((result) => {
        setUsers(result.users);
        setCanManageUsers(true);
      })
      .catch((error) => setUserError(error.message || "Could not load user access."));
  }, [user?.role]);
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
  function getProcessRuleValues(brand, rule, processId) {
    return rule?.processRules?.find((item) => item.processId === processId) || {
      processId,
      workingDays: rule?.workingDays || [],
      minimumStaff: rule?.minimumStaff || 1,
    };
  }
  function updateProcessRule(brand, rule, processId, changes) {
    const processRules = brand.processes.map((id) => {
      const current = getProcessRuleValues(brand, rule, id);
      return { ...current, ...(id === processId ? changes : {}) };
    });
    updateWorkingRule(brand.id, { processRules });
    addAuditLog("Process scheduling rule changed", `${brand.name} · ${data.processes.find((item) => item.id === processId)?.name || processId}`);
  }
  function toggleProcessDay(brand, rule, processId, day) {
    const current = getProcessRuleValues(brand, rule, processId);
    const workingDays = current.workingDays.includes(day)
      ? current.workingDays.filter((item) => item !== day)
      : [...current.workingDays, day].sort();
    updateProcessRule(brand, rule, processId, { workingDays });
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
      body: JSON.stringify(userForm.role === "Pod Lead" ? { role: userForm.role, employeeId: userForm.employeeId } : userForm),
    });
    const result = await response.json();
    if (!response.ok) {
      setUserError(result.error || "The account could not be created.");
      return;
    }
    setUsers((current) => [...current, result.user]);
    setUserForm({ name: "", email: "", password: "", role: "Operations Manager", podId: "", employeeId: "" });
  }
  const roleDescription = userForm.role === "Pod Lead"
    ? "Team lead: manages employees in the selected pod and views their leave requests. The Super Admin makes leave decisions."
    : userForm.role === "Operations Manager"
      ? "Daily operations: manages employees, assignments, availability, and roster plans. Brand/process setup and final leave decisions stay with the Super Admin."
      : "Workspace owner: manages brands, processes, manager access, and final leave decisions, with full workspace visibility.";
  if (user?.role === "Pod Lead") return <><PageHeader eyebrow="MANAGE" title="Settings" description="Workspace rules and brand settings are managed by the Super Admin." /><div className="panel empty-state"><strong>Ask your Super Admin to change workspace settings.</strong><p>You can manage employees and review leave requests for your pod from their sections.</p></div></>;

  return <>
    <PageHeader eyebrow="MANAGE" title="Settings & user access" description="Manage operating rules, holidays, and employee accounts." />
    <div className="settings-note"><strong>Keep calendars and people separate</strong><p>A brand calendar defines when work is required. Weekly offs and leave define when an employee is available. The scheduler checks both.</p></div>
    <div className="settings-list">{data.brands.map((brand)=>{const rule=data.workingRules.find((item)=>item.brandId===brand.id);return <section className="panel settings-card" key={brand.id}><div className="settings-brand"><span className={`brand-logo brand-${brand.color}`}>{brand.initials}</span><span><strong>{brand.name}</strong><small>{brand.calendar} · {brand.processes.length} processes</small></span></div><label className="coverage-setting">Default minimum people per process<input type="number" min="1" max="20" value={rule?.minimumStaff||1} onChange={(event)=>changeMinimum(brand.id,event.target.value)}/></label><div className="days-setting"><span>Brand operating days</span><div>{dayLabels.map((day,index)=><button type="button" className={rule?.workingDays.includes(index)?"day-chip selected":"day-chip"} key={day} onClick={()=>toggleDay(brand.id,index)}>{day}</button>)}</div></div><div className="process-rule-list">{brand.processes.map((processId)=>{const process=data.processes.find((item)=>item.id===processId);const processRule=getProcessRuleValues(brand,rule,processId);return <div className="process-rule" key={processId}><div className="process-rule-heading"><strong>{process?.name||processId}</strong><label>Minimum people<input type="number" min="1" max="100" value={processRule.minimumStaff} onChange={(event)=>updateProcessRule(brand,rule,processId,{minimumStaff:Number(event.target.value)})}/></label></div><div className="days-setting"><span>Process operating days</span><div>{dayLabels.map((day,index)=><button type="button" className={processRule.workingDays.includes(index)?"day-chip selected":"day-chip"} key={day} onClick={()=>toggleProcessDay(brand,rule,processId,index)}>{day}</button>)}</div></div></div>})}</div></section>})}</div>
    <section className="panel holiday-panel"><div className="section-heading"><div><h2>Public holidays</h2><p>These holidays close brands that do not run 365 days.</p></div></div><form className="holiday-form" onSubmit={saveHoliday}><label>Holiday name<input required value={holidayName} onChange={(event)=>setHolidayName(event.target.value)} placeholder="e.g. New Year’s Day"/></label><label>Date<input required type="date" value={holidayDate} onChange={(event)=>setHolidayDate(event.target.value)}/></label><button className="button button-primary" type="submit"><CalendarPlus size={14}/> Add holiday</button></form><div className="holiday-list">{data.publicHolidays.map((holiday)=><div key={holiday.id}><span>{holiday.name}</span><small>{holiday.date} · {holiday.region}</small></div>)}</div></section>
    {canManageUsers&&<section className="panel users-panel"><div className="section-heading"><div><h2>Manager access</h2><p>Pod Leads are selected from existing employees and keep their current login.</p></div></div><form className="user-form" onSubmit={createUser}>
      <label>Role<select value={userForm.role} onChange={(event)=>setUserForm({...userForm,role:event.target.value,employeeId:""})}><option>Operations Manager</option><option>Pod Lead</option><option>Super Admin</option></select></label>
      {userForm.role==="Pod Lead" ? <label>Existing employee<select required value={userForm.employeeId} onChange={(event)=>setUserForm({...userForm,employeeId:event.target.value})}><option value="">Choose an employee</option>{data.employees.filter((person)=>person.status==="Active"&&person.podId).map((person)=><option key={person.id} value={person.id}>{person.name} · {data.pods.find((pod)=>pod.id===person.podId)?.name}</option>)}</select></label> : <>
        <label>Name<input required minLength="2" value={userForm.name} onChange={(event)=>setUserForm({...userForm,name:event.target.value})}/></label><label>Email<input required type="email" value={userForm.email} onChange={(event)=>setUserForm({...userForm,email:event.target.value})}/></label><label>Temporary password<input required type="password" minLength="12" value={userForm.password} onChange={(event)=>setUserForm({...userForm,password:event.target.value})}/></label>
      </>}
      <button className="button button-primary" type="submit">{userForm.role==="Pod Lead"?"Assign Pod Lead role":"Create account"}</button>
    </form><p className="role-description">{roleDescription}</p>{userError&&<p className="login-error" role="alert">{userError}</p>}<div className="user-list">{users.map((user)=><div key={user.id}><strong>{user.name}</strong><small>{user.email}</small><span className={`role-badge ${getRoleColorClass(user.role)}`}>{user.role}</span><StatusBadge tone={user.active?"green":"red"}>{user.active?"Active":"Inactive"}</StatusBadge></div>)}</div></section>}
  </>;
}
