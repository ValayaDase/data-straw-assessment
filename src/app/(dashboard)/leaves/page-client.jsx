"use client";

import { useAppData } from "@/components/app-provider";
import { Initials, PageHeader, StatusBadge } from "@/components/ui/page-header";

function formatDate(value) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date(`${value}T12:00:00`));
}

export default function LeavesPage() {
  const { data, user, updateLeave } = useAppData();
  const canDecideLeaves = user?.role === "Super Admin";
  const requestScope = user?.role === "Pod Lead" ? "your team" : "the workspace";
  const pending = data.leaveRequests.filter((leave) => leave.status === "Pending");
  return <>
    <PageHeader eyebrow="WORKFORCE" title="Leave requests" description={canDecideLeaves ? "Review all time-off requests and decide how they affect scheduled coverage." : `View requests for ${requestScope}. The Super Admin makes approval decisions.`} />
    <div className="leave-summary"><div className="panel"><span>Pending review</span><strong>{pending.length}</strong></div><div className="panel"><span>Approved this month</span><strong>{data.leaveRequests.filter((leave)=>leave.status==="Approved").length}</strong></div><div className="panel"><span>Rejected this month</span><strong>{data.leaveRequests.filter((leave)=>leave.status==="Rejected").length}</strong></div></div>
    <section className="panel table-panel"><div className="table-toolbar"><div><strong>{canDecideLeaves ? "All requests" : user?.role === "Pod Lead" ? "Team requests" : "Workspace requests"}</strong><p>{canDecideLeaves ? "Coverage is rechecked before approval; approved leave is removed from the draft roster." : "Pending requests are visible to operations leads; the Super Admin makes decisions."}</p></div><div className="filter-pills"><span className="selected">All requests</span><span>Pending ({pending.length})</span></div></div><div className="responsive-table"><table><thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Duration</th><th>Status</th><th>Decision</th></tr></thead><tbody>{data.leaveRequests.map((leave)=>{const employee=data.employees.find((person)=>person.id===leave.employeeId);const start=new Date(`${leave.startDate}T12:00:00`);const end=new Date(`${leave.endDate}T12:00:00`);const duration=Math.round((end-start)/86400000)+1;return <tr key={leave.id}><td><div className="employee-cell"><Initials name={employee?.name||"?"}/><span><strong>{employee?.name||"Unknown employee"}</strong><small>{employee?.email||""}</small></span></div></td><td>{leave.type}</td><td>{formatDate(leave.startDate)} – {formatDate(leave.endDate)}</td><td>{duration} day{duration===1?"":"s"}</td><td><StatusBadge tone={leave.status==="Approved"?"green":leave.status==="Rejected"?"red":"amber"}>{leave.status}</StatusBadge>{leave.decisionReason&&<small className="muted-cell">{leave.decisionReason}</small>}</td><td>{leave.status==="Pending"&&canDecideLeaves?<div className="decision-actions"><button className="button button-small button-secondary" onClick={()=>updateLeave(leave.id,"Rejected")}>Decline</button><button className="button button-small button-primary" onClick={()=>updateLeave(leave.id,"Approved")}>Approve</button></div>:leave.status==="Pending"?<span className="muted-cell">Waiting for Super Admin</span>:<span className="muted-cell">Reviewed</span>}</td></tr>})}</tbody></table></div></section>
  </>;
}
