"use client";

import Link from "next/link";
import { useState } from "react";
import { useAppData } from "@/components/app-provider";
import { findReplacementResources, validateRoster } from "@/scheduler";
import { createClientId } from "@/lib/client-id";
import { Initials, PageHeader, StatusBadge } from "@/components/ui/page-header";

export default function ConflictsPage() {
  const { data, user, generateMonthlyRoster, addAuditLog, reportConflict, resolveConflict, saveError } = useAppData();
  const [recalculating, setRecalculating] = useState(false);
  const [employeeId, setEmployeeId] = useState(data.employees[0]?.id || "");
  const [date, setDate] = useState("");
  const [detail, setDetail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const isPodLead = user?.role === "Pod Lead";
  const canResolveReports = ["Super Admin", "Operations Manager"].includes(user?.role);
  const validation = validateRoster(data.roster, data);
  const issues = [
    ...validation.gaps.map((gap) => ({ id: `${gap.date}-${gap.brandId}-${gap.processId}`, kind: "Coverage gap", date: gap.date, brandId: gap.brandId, processId: gap.processId, detail: `${gap.missing} more team member${gap.missing === 1 ? "" : "s"} needed`, tone: "amber" })),
    ...validation.errors.map((error, index) => ({ id: `error-${index}`, kind: error.type, date: error.date || "Review", brandId: error.entry?.brandId, processId: error.entry?.processId, employeeId: error.entry?.employeeId, detail: "This assignment needs attention", tone: "red" })),
  ];
  const reports = data.schedulingConflicts || [];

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

  async function submitReport(event) {
    event.preventDefault();
    if (!employeeId || !date || detail.trim().length < 5) return;
    setSubmitting(true);
    const ok = await reportConflict({ id: createClientId("conflict-report"), employeeId, date, detail: detail.trim() });
    if (ok) setDetail("");
    setSubmitting(false);
  }

  async function markResolved(id) {
    await resolveConflict(id);
  }

  return <>
    <PageHeader eyebrow="PLANNING" title="Conflicts & coverage" description={isPodLead ? "Report scheduling issues and monitor coverage for your pod." : "Review constraints that need an operations manager’s attention before publication."} action={!isPodLead && <button className="button button-secondary" onClick={refreshRoster} disabled={recalculating}>{recalculating ? "Recalculating…" : "Recalculate draft"}</button>} />
    {isPodLead ? <>
      <section className="panel form-panel"><div className="form-title"><div><strong>Report a team scheduling conflict</strong><p>This report will be visible to the Operations Manager and Super Admin.</p></div></div><form className="form-grid" onSubmit={submitReport}><label>Team member<select required value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}><option value="">Choose a team member</option>{data.employees.filter((person) => person.status === "Active").map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label>Date<input required type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label><label>What needs attention?<textarea required minLength={5} maxLength={500} value={detail} onChange={(event) => setDetail(event.target.value)} placeholder="Describe the schedule or coverage issue" /></label><button className="button button-primary form-submit" type="submit" disabled={submitting || !employeeId}>{submitting ? "Sending…" : "Submit conflict report"}</button></form>{saveError && <p className="login-error" role="alert">{saveError}</p>}</section>
    </> : <div className="conflict-summary"><div className="panel"><span>Coverage gaps</span><strong>{validation.gaps.length}</strong><small>Minimum staffing not met</small></div><div className="panel"><span>Hard constraint issues</span><strong>{validation.errors.length}</strong><small>Must be resolved before publishing</small></div><div className="panel"><span>Roster status</span><StatusBadge tone={data.roster.status === "Published" ? "green" : "amber"}>{data.roster.status}</StatusBadge><small>{data.roster.entries.length} assignments in current draft</small></div></div>}

    {!isPodLead && <section className="panel table-panel"><div className="table-toolbar"><div><strong>Issues to review</strong><p>Recommendations are checked against employee eligibility.</p></div><span className="filter-pills"><span className="selected">All ({issues.length})</span><span>Coverage gaps ({validation.gaps.length})</span><span>Hard rules ({validation.errors.length})</span></span></div>
      {issues.length === 0 ? <div className="all-clear-box"><span>✓</span><strong>No open scheduling conflicts</strong><p>Generate a roster when you’re ready to plan the next month.</p></div> : <div className="conflict-list">{issues.slice(0, 100).map((issue) => { const brand = data.brands.find((item) => item.id === issue.brandId); const process = data.processes.find((item) => item.id === issue.processId); const employee = data.employees.find((item) => item.id === issue.employeeId); const entry = { employeeId: issue.employeeId, brandId: issue.brandId, processId: issue.processId, date: issue.date }; const replacements = issue.kind === "Coverage gap" ? findReplacementResources(data, entry) : []; return <article className="conflict-item" key={issue.id}><span className={`conflict-indicator ${issue.tone}`}>!</span><div className="conflict-main"><div className="conflict-topline"><strong>{issue.kind}</strong><StatusBadge tone={issue.tone}>{issue.tone === "amber" ? "Needs coverage" : "Hard constraint"}</StatusBadge></div><p>{issue.detail}{brand ? ` · ${brand.name}` : ""}{process ? ` · ${process.shortName}` : ""}{employee ? ` · ${employee.name}` : ""}</p><small>{issue.date}</small>{replacements.length > 0 && <div className="recommendation"><strong>Eligible backup resources</strong><div>{replacements.slice(0, 3).map((person) => <span className="recommend-person" key={person.id}><Initials name={person.name} size="small" />{person.name}</span>)}</div></div>}</div></article>; })}</div>}
      <p className="form-help">Use the roster page to reassign people and close coverage gaps. <Link className="text-link" href="/roster">Open roster</Link></p>
    </section>}

    <section className="panel table-panel"><div className="table-toolbar"><div><strong>Pod Lead reports</strong><p>Team reports stay available for follow-up and audit.</p></div><span>{reports.filter((item) => !item.resolved).length} open</span></div>{reports.length === 0 ? <div className="empty-table">No team conflict reports have been submitted.</div> : <div className="conflict-list">{reports.map((report) => { const employee = data.employees.find((person) => person.id === report.employeeId); return <article className="conflict-item" key={report.id}><span className="conflict-indicator amber">!</span><div className="conflict-main"><div className="conflict-topline"><strong>Team scheduling report</strong><StatusBadge tone={report.resolved ? "green" : "amber"}>{report.resolved ? "Resolved" : "Open"}</StatusBadge></div><p>{report.detail} · {employee?.name || "Team member"}</p><small>{report.date} · Reported by {report.reportedByName || "Pod Lead"}{report.resolvedBy ? ` · Resolved by ${report.resolvedBy}` : ""}</small>{canResolveReports && !report.resolved && <button className="button button-secondary" onClick={() => markResolved(report.id)}>Mark resolved</button>}</div></article>; })}</div>}</section>
  </>;
}
