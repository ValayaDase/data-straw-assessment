"use client";

import { useState } from "react";
import { useAppData } from "@/components/app-provider";
import { findReplacementResources, validateRoster } from "@/scheduler";
import { Initials, PageHeader, StatusBadge } from "@/components/ui/page-header";

export default function ConflictsPage() {
  const { data, generateMonthlyRoster, addAuditLog } = useAppData();
  const [recalculating, setRecalculating] = useState(false);
  const validation = validateRoster(data.roster, data);
  const issues = [
    ...validation.gaps.map((gap) => ({ id: `${gap.date}-${gap.brandId}-${gap.processId}`, kind: "Coverage gap", date: gap.date, brandId: gap.brandId, processId: gap.processId, detail: `${gap.missing} more team member${gap.missing === 1 ? "" : "s"} needed`, tone: "amber" })),
    ...validation.errors.map((error, index) => ({ id: `error-${index}`, kind: error.type, date: error.date || "Review", brandId: error.entry?.brandId, processId: error.entry?.processId, employeeId: error.entry?.employeeId, detail: "This assignment needs attention", tone: "red" })),
  ];

  async function refreshRoster() {
    setRecalculating(true);
    try {
      const result = await generateMonthlyRoster(data.roster.year, data.roster.month);
      await addAuditLog("Conflicts recalculated", `${result.validation.gaps.length} coverage gaps remain`);
    } catch {
      // The shared workspace notice displays the recalculation error.
    } finally {
      setRecalculating(false);
    }
  }

  return <>
    <PageHeader eyebrow="PLANNING" title="Conflicts & coverage" description="Review constraints that need a manager’s attention before publication." action={<button className="button button-secondary" onClick={refreshRoster} disabled={recalculating}>{recalculating?"Recalculating…":"Recalculate draft"}</button>} />
    <div className="conflict-summary"><div className="panel"><span>Coverage gaps</span><strong>{validation.gaps.length}</strong><small>Minimum staffing not met</small></div><div className="panel"><span>Hard constraint issues</span><strong>{validation.errors.length}</strong><small>Must be resolved before publishing</small></div><div className="panel"><span>Roster status</span><StatusBadge tone={data.roster.status==="Published"?"green":"amber"}>{data.roster.status}</StatusBadge><small>{data.roster.entries.length} assignments in current draft</small></div></div>
    <section className="panel table-panel"><div className="table-toolbar"><div><strong>Issues to review</strong><p>Recommendations are checked against employee eligibility.</p></div><span className="filter-pills"><span className="selected">All ({issues.length})</span><span>Coverage gaps ({validation.gaps.length})</span><span>Hard rules ({validation.errors.length})</span></span></div>
      {issues.length===0?<div className="all-clear-box"><span>✓</span><strong>No open scheduling conflicts</strong><p>Generate a roster when you’re ready to plan the next month.</p></div>:<div className="conflict-list">{issues.slice(0,100).map((issue)=>{const brand=data.brands.find((item)=>item.id===issue.brandId);const process=data.processes.find((item)=>item.id===issue.processId);const employee=data.employees.find((item)=>item.id===issue.employeeId);const entry={employeeId:issue.employeeId,brandId:issue.brandId,processId:issue.processId,date:issue.date};const replacements=issue.kind==="Coverage gap"?findReplacementResources(data,entry):[];return <article className="conflict-item" key={issue.id}><span className={`conflict-indicator ${issue.tone}`}>!</span><div className="conflict-main"><div className="conflict-topline"><strong>{issue.kind}</strong><StatusBadge tone={issue.tone}>{issue.tone==="amber"?"Needs coverage":"Hard constraint"}</StatusBadge></div><p>{issue.detail}{brand?` · ${brand.name}`:""}{process?` · ${process.shortName}`:""}{employee?` · ${employee.name}`:""}</p><small>{issue.date}</small>{replacements.length>0&&<div className="recommendation"><strong>Eligible backup resources</strong><div>{replacements.slice(0,3).map((person)=><span className="recommend-person" key={person.id}><Initials name={person.name} size="small"/>{person.name}</span>)}</div></div>}</div></article>})}</div>}
    </section>
  </>;
}
