"use client";

import { useState } from "react";
import { CalendarPlus } from "lucide-react";
import { useAppData } from "@/components/app-provider";
import { PageHeader, StatusBadge } from "@/components/ui/page-header";
import { createClientId } from "@/lib/client-id";

function todayKey() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

export default function MyLeavesPage() {
  const { data, requestLeave } = useAppData();
  const employee = data.employees[0];
  const [form, setForm] = useState({ startDate: todayKey(), endDate: todayKey(), type: "Annual leave" });
  const [error, setError] = useState("");
  if (!employee) return <div className="panel empty-table">No employee profile is linked to your account. Contact an administrator.</div>;
  const leaves = data.leaveRequests.filter((leave) => leave.employeeId === employee.id);

  function submit(event) {
    event.preventDefault();
    if (form.endDate < form.startDate) {
      setError("The end date must be the same as or later than the start date.");
      return;
    }
    setError("");
    requestLeave({ id: createClientId("leave"), employeeId: employee.id, ...form, status: "Pending" });
  }

  return <>
    <PageHeader eyebrow="MY WORKSPACE" title="Time off" description="Request leave or a comp-off. Coverage is checked first, then the Super Admin reviews covered requests." />
    <form className="panel employee-request-form" onSubmit={submit}><div className="form-title"><CalendarPlus size={18}/><div><strong>Request time off</strong><p>If a scheduled shift has no safe replacement, the system declines the request and explains why.</p></div></div><div className="employee-form-grid"><label>Type<select value={form.type} onChange={(event)=>setForm({...form,type:event.target.value})}><option>Annual leave</option><option>Personal leave</option><option>Comp-off</option></select></label><label>Start date<input type="date" min={todayKey()} required value={form.startDate} onChange={(event)=>setForm({...form,startDate:event.target.value})}/></label><label>End date<input type="date" min={form.startDate} required value={form.endDate} onChange={(event)=>setForm({...form,endDate:event.target.value})}/></label><button className="button button-primary" type="submit">Send to Super Admin</button></div>{error&&<p className="login-error">{error}</p>}</form>
    <section className="panel table-panel"><div className="table-toolbar"><div><strong>Your requests</strong><p>Requests with safe coverage go to the Super Admin for review.</p></div></div>{leaves.length===0?<div className="empty-table">You have not requested time off.</div>:<div className="responsive-table"><table><thead><tr><th>Type</th><th>Dates</th><th>Status</th></tr></thead><tbody>{leaves.map((leave)=><tr key={leave.id}><td>{leave.type}</td><td>{leave.startDate} – {leave.endDate}</td><td><StatusBadge tone={leave.status==="Approved"?"green":leave.status==="Rejected"?"red":"amber"}>{leave.status}</StatusBadge>{leave.decisionReason&&<small className="muted-cell">{leave.decisionReason}</small>}</td></tr>)}</tbody></table></div>}</section>
  </>;
}
