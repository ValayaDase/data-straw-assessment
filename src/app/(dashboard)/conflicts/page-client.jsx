"use client";

import Link from "next/link";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { useAppData } from "@/components/app-provider";
import { findReplacementResources, validateRoster } from "@/scheduler";
import { createClientId } from "@/lib/client-id";
import { Initials, PageHeader, StatusBadge } from "@/components/ui/page-header";

function severityTone(severity) {
  if (severity === "Hard Constraint" || severity === "Critical") return "red";
  if (severity === "Soft Constraint" || severity === "Warning" || severity === "Soft") return "amber";
  return "blue";
}

export default function ConflictsPage() {
  const { data, user, generateMonthlyRoster, recalculateRosterConflicts, addAuditLog, reportConflict, resolveConflict, resolveRosterConflict, saveError } = useAppData();
  const [recalculating, setRecalculating] = useState(false);
  const [replanning, setReplanning] = useState(false);
  const [replanMessage, setReplanMessage] = useState("");
  const [employeeId, setEmployeeId] = useState(data.employees[0]?.id || "");
  const [date, setDate] = useState("");
  const [detail, setDetail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resolvingId, setResolvingId] = useState("");
  const [severityFilter, setSeverityFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("Open");
  const [explanations, setExplanations] = useState({});
  const [explainingId, setExplainingId] = useState("");
  const [aiError, setAiError] = useState("");
  const isPodLead = user?.role === "Pod Lead";
  const canResolve = user?.role === "Operations Manager";
  const canSeeReplan = ["Super Admin", "Operations Manager"].includes(user?.role);
  const validation = validateRoster(data.roster, data);
  const currentIds = new Set(validation.conflicts.map((item) => item.id));
  const historical = (data.schedulingConflicts || []).filter((item) => item.type !== "Team report" && item.resolutionStatus === "Resolved" && !currentIds.has(item.id));
  const conflicts = [...validation.conflicts, ...historical];
  const reports = (data.schedulingConflicts || []).filter((item) => item.type === "Team report");
  const filteredConflicts = conflicts.filter((item) => {
    const status = item.resolutionStatus || (item.resolved ? "Resolved" : "Open");
    const severityMatches = severityFilter === "All" || item.severity === severityFilter;
    const statusMatches = statusFilter === "All" || status === statusFilter;
    return severityMatches && statusMatches;
  });

  async function refreshRoster() {
    setRecalculating(true);
    try {
      const result = await recalculateRosterConflicts();
      await addAuditLog("Conflicts recalculated", `${result.conflicts.filter((item) => item.severity === "Hard Constraint").length} hard conflicts found`);
    } catch {
      // The shared workspace notice shows the recalculation error.
    } finally {
      setRecalculating(false);
    }
  }

  async function replanSchedule() {
    const monthName = new Intl.DateTimeFormat("en", { month: "long" }).format(new Date(data.roster.year, data.roster.month, 1));
    if (!window.confirm(`Approve a full ${monthName} ${data.roster.year} schedule replan for all brands? Employee assignments may change.`)) return;
    setReplanning(true);
    setReplanMessage("");
    try {
      const result = await generateMonthlyRoster(data.roster.year, data.roster.month, "replan");
      const hardConflicts = result.validation.conflicts.filter((item) => item.severity === "Hard Constraint").length;
      await addAuditLog("Schedule replanned by Operations Manager", `${monthName} ${data.roster.year} · ${result.roster.entries.length} assignments · ${result.validation.gaps.length} coverage gaps · ${hardConflicts} hard conflicts`);
      setReplanMessage(result.validation.gaps.length || hardConflicts
        ? `Schedule replanned. ${result.validation.gaps.length} coverage gaps and ${hardConflicts} hard conflicts remain; each open conflict now explains the missing skill, linked staff, daily capacity, or scheduling restriction.`
        : `Schedule replanned for ${monthName} ${data.roster.year}. All checks passed.`);
    } catch (error) {
      setReplanMessage(error.message || "The schedule could not be replanned.");
    } finally {
      setReplanning(false);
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

  async function resolve(issue, entryId, replacement) {
    const reason = window.prompt("Reason for this roster override (required):", "Resolved by selecting an eligible replacement");
    if (reason === null || reason.trim().length < 5) return;
    setResolvingId(issue.id);
    await resolveRosterConflict({ conflictId: issue.id, ...(entryId ? { entryId } : {}), employeeId: replacement.id, reason: reason.trim() });
    setResolvingId("");
  }

  async function explain(issue) {
    setAiError("");
    setExplainingId(issue.id);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch("/api/conflicts/explain", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conflictId: issue.id }), signal: controller.signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Gemini could not explain this conflict.");
      setExplanations((current) => ({ ...current, [issue.id]: result.explanation }));
    } catch (error) { setAiError(error.name === "AbortError" ? "Gemini took too long to respond. Check GEMINI_API_KEY and the server terminal, then try again." : error.message || "Gemini could not explain this conflict."); }
    finally { window.clearTimeout(timeout); setExplainingId(""); }
  }

  async function closeTeamReport(id) {
    await resolveConflict(id);
  }

  return <>
    <PageHeader eyebrow="PLANNING" title="Conflicts & coverage" description={isPodLead ? "Review your pod’s conflicts and report scheduling issues." : canResolve ? "Review blockers and replan the selected month after approval. The system reports why any gaps remain." : "Review roster conflicts and coverage. The Operations Manager approves and applies roster changes."} action={!isPodLead && <div className="conflict-actions"><button className="button button-secondary" onClick={refreshRoster} disabled={recalculating || replanning}>{recalculating ? "Recalculating…" : "Recalculate checks"}</button>{canSeeReplan&&<button className="button button-primary" onClick={replanSchedule} disabled={!canResolve || replanning || recalculating} title={canResolve?"Replan the full selected month":"Only the Operations Manager can approve a schedule replan"}><RefreshCw size={15}/>{replanning?"Replanning schedule…":"Replan schedule"}</button>}</div>} />

    {replanMessage&&<p className="form-help" role="status">{replanMessage}</p>}

    {isPodLead ? <section className="panel form-panel"><div className="form-title"><div><strong>Report a team scheduling conflict</strong><p>Reports are visible to the Operations Manager and Super Admin.</p></div></div><form className="form-grid" onSubmit={submitReport}><label>Team member<select required value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}><option value="">Choose a team member</option>{data.employees.filter((person) => person.status === "Active").map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label>Date<input required type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label><label>What needs attention?<textarea required minLength={5} maxLength={500} value={detail} onChange={(event) => setDetail(event.target.value)} placeholder="Describe the schedule or coverage issue" /></label><button className="button button-primary form-submit" type="submit" disabled={submitting || !employeeId}>{submitting ? "Sending…" : "Submit conflict report"}</button></form>{saveError && <p className="login-error" role="alert">{saveError}</p>}</section> : <div className="conflict-summary"><div className="panel"><span>Hard constraints</span><strong>{validation.conflicts.filter((item) => item.severity === "Hard Constraint").length}</strong><small>Prevent roster publishing</small></div><div className="panel"><span>Soft warnings</span><strong>{validation.conflicts.filter((item) => item.severity === "Soft Constraint").length}</strong><small>Do not block publishing</small></div><div className="panel"><span>Roster status</span><StatusBadge tone={data.roster.status === "Published" ? "green" : "amber"}>{data.roster.status}</StatusBadge><small>{data.roster.entries.length} assignments checked</small></div></div>}

    <section className="panel table-panel"><div className="table-toolbar"><div><strong>Roster conflicts</strong><p>Hard rules are checked locally and again on the server before saving or publishing.</p></div><div className="filter-pills"><label>Severity<select value={severityFilter} onChange={(event) => setSeverityFilter(event.target.value)}><option>All</option><option>Hard Constraint</option><option>Soft Constraint</option><option>Informational</option></select></label><label>Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option>Open</option><option>Resolved</option><option>Informational</option><option>All</option></select></label></div></div>
      {saveError && !isPodLead && <p className="login-error" role="alert">{saveError}</p>}{filteredConflicts.length === 0 ? <div className="all-clear-box"><span>✓</span><strong>No conflicts match these filters</strong><p>Generate or recalculate the roster to run the latest checks.</p></div> : <div className="conflict-list">{filteredConflicts.map((issue) => {
        const employee = data.employees.find((person) => person.id === issue.employeeId);
        const brand = data.brands.find((item) => item.id === issue.brandId);
        const process = data.processes.find((item) => item.id === issue.processId);
        const pod = data.pods.find((item) => item.id === issue.podId);
        const entryId = issue.relatedEntryIds?.[0];
        const entry = entryId ? data.roster.entries.find((item) => item.id === entryId) : null;
        const target = { date: issue.date, brandId: issue.brandId, processId: issue.processId, employeeId: issue.employeeId };
        const suggestions = issue.severity === "Hard Constraint" ? findReplacementResources(data, target) : [];
        const status = issue.resolutionStatus || (issue.resolved ? "Resolved" : "Open");
        return <article className="conflict-item" key={issue.id}><span className={`conflict-indicator ${severityTone(issue.severity)}`}>!</span><div className="conflict-main"><div className="conflict-topline"><strong>{issue.type}</strong><div><StatusBadge tone={severityTone(issue.severity)}>{issue.severity}</StatusBadge> <StatusBadge tone={status === "Resolved" || status === "Informational" ? "green" : "amber"}>{status}</StatusBadge></div></div><p>{issue.description || issue.detail}</p><small>{issue.date || "Date not specified"}{employee ? ` · ${employee.name}` : ""}{brand ? ` · ${brand.name}` : ""}{process ? ` · ${process.name}` : ""}{pod ? ` · ${pod.name}` : ""}</small>
          {suggestions.length > 0 && status === "Open" && canResolve && <div className="recommendation"><strong>{issue.type === "Coverage gap" ? "System recommended eligible people" : "System recommended replacements"}</strong><p>{issue.type === "Coverage gap" ? "Approve a person and the system will add any missing brand/process assignment, replan that brand for the month, and recheck the remaining gaps." : "Review a recommendation and approve it to apply. The server checks the full roster again before saving."}</p><div>{suggestions.map((person, index) => <span className="recommend-person" key={person.id}><Initials name={person.name} size="small" />{person.name}{index === 0 && <small>Recommended</small>}<button className="button button-secondary" onClick={() => resolve(issue, issue.type === "Coverage gap" ? undefined : entry?.id, person)} disabled={resolvingId === issue.id}>{resolvingId === issue.id ? "Replanning…" : issue.type === "Coverage gap" ? "Approve and replan" : "Approve and assign"}</button></span>)}</div></div>}
          {issue.severity === "Hard Constraint" && canResolve && suggestions.length === 0 && (issue.type === "Missing Pod Lead" ? <p className="form-help">Assign an active employee from this pod under <Link className="text-link" href="/assignments">Pods & assignments</Link>.</p> : issue.type === "Coverage gap" ? <p className="form-help">No eligible replacement suggestion is available. Use <strong>Replan schedule</strong> above; the system will explain if the required skill, linked employees, or schedule capacity is missing.</p> : <p className="form-help">No eligible replacement is available. Review employee assignments, availability, and coverage requirements.</p>)}
          <button className="button button-secondary" onClick={() => explain(issue)} disabled={explainingId === issue.id}>{explainingId === issue.id ? "Asking Gemini…" : "Explain with Gemini"}</button>{explanations[issue.id] && <p className="assistant-explanation">{explanations[issue.id]}</p>}{aiError && <p className="login-error" role="alert">{aiError}</p>}
        </div></article>;
      })}</div>}
      {!isPodLead && <p className="form-help">Manual changes require a reason and are revalidated before they are saved. <Link className="text-link" href="/roster">Open roster</Link></p>}
    </section>

    <section className="panel table-panel"><div className="table-toolbar"><div><strong>Pod Lead reports</strong><p>Reports are separate from deterministic roster-rule conflicts.</p></div><span>{reports.filter((item) => !item.resolved).length} open</span></div>{reports.length === 0 ? <div className="empty-table">No team conflict reports have been submitted.</div> : <div className="conflict-list">{reports.map((report) => { const reportedEmployee = data.employees.find((person) => person.id === report.employeeId); return <article className="conflict-item" key={report.id}><span className="conflict-indicator amber">!</span><div className="conflict-main"><div className="conflict-topline"><strong>Team scheduling report</strong><StatusBadge tone={report.resolved ? "green" : "amber"}>{report.resolved ? "Resolved" : "Open"}</StatusBadge></div><p>{report.detail} · {reportedEmployee?.name || "Team member"}</p><small>{report.date} · Reported by {report.reportedByName || "Pod Lead"}{report.resolvedBy ? ` · Closed by ${report.resolvedBy}` : ""}</small>{canResolve && !report.resolved && <button className="button button-secondary" onClick={() => closeTeamReport(report.id)}>Mark report reviewed</button>}</div></article>; })}</div>}</section>
  </>;
}
