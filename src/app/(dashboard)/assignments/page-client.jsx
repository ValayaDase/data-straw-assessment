"use client";

import { useState } from "react";
import { Plus, Users } from "lucide-react";
import { useAppData } from "@/components/app-provider";
import { Initials, PageHeader, SectionHeading, StatusBadge } from "@/components/ui/page-header";
import { createClientId } from "@/lib/client-id";

export default function AssignmentsPage() {
  const { data, user, addAssignment, addPod, addAuditLog, loadWorkspace } = useAppData();
  const canManageAssignments = ["Super Admin", "Operations Manager"].includes(user?.role);
  const canManagePods = user?.role === "Super Admin";
  const canAssignPodLeads = user?.role === "Operations Manager";
  const activeBrands = data.brands.filter((brand) => brand.active !== false);
  const [brandId, setBrandId] = useState(data.brands.find((brand) => brand.active !== false)?.id || "");
  const [processId, setProcessId] = useState(data.processes.find((process) => process.active !== false && data.brands.find((brand) => brand.active !== false)?.processes.includes(process.id))?.id || "");
  const [employeeId, setEmployeeId] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [showPodForm, setShowPodForm] = useState(false);
  const [podName, setPodName] = useState("");
  const [formMessage, setFormMessage] = useState("");
  const [podMessage, setPodMessage] = useState("");
  const [leadMessage, setLeadMessage] = useState("");
  const [leadSavingId, setLeadSavingId] = useState("");
  const [leadSelections, setLeadSelections] = useState({});

  async function managePod(method, pod) {
    setPodMessage("");
    let changes;
    if (method === "PATCH") {
      const name = window.prompt("Update pod name", pod.name);
      if (name === null || name.trim() === pod.name) return;
      changes = { name: name.trim() };
    } else if (!window.confirm(`Remove ${pod.name}? Empty pods are archived so historical records remain available.`)) return;
    try {
      const response = await fetch("/api/catalog", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "pod", id: pod.id, ...(changes ? { changes } : {}) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Pod change could not be saved.");
      await loadWorkspace(false);
    } catch (error) { setPodMessage(error.message); }
  }

  const selectedBrand = activeBrands.find((brand) => brand.id === brandId);
  const selectedProcessId = selectedBrand?.processes.includes(processId) && data.processes.some((process) => process.id === processId && process.active !== false)
    ? processId
    : selectedBrand?.processes.find((id) => data.processes.some((process) => process.id === id && process.active !== false)) || "";
  const eligibleEmployees = data.employees.filter((person) => person.status === "Active" && person.skills.includes(selectedProcessId) && data.processes.some((process) => process.id === selectedProcessId && process.active !== false));

  function changeProcess(nextProcessId) {
    setProcessId(nextProcessId);
    const nextEligible = data.employees.find((person) => person.status === "Active" && person.skills.includes(nextProcessId));
    if (!nextEligible || !eligibleEmployees.some((person) => person.id === employeeId && person.skills.includes(nextProcessId))) {
      setEmployeeId(nextEligible?.id || "");
    }
  }

  function changeBrand(nextBrandId) {
    const nextBrand = activeBrands.find((brand) => brand.id === nextBrandId);
    const nextProcessId = nextBrand?.processes.find((id) => data.processes.some((process) => process.id === id && process.active !== false)) || "";
    setBrandId(nextBrandId);
    setProcessId(nextProcessId);
    const nextEligible = data.employees.find((person) => person.status === "Active" && person.skills.includes(nextProcessId));
    setEmployeeId(nextEligible?.id || "");
  }

  async function createAssignment(event) {
    event.preventDefault();
    setFormMessage("");
    if (!eligibleEmployees.some((person) => person.id === employeeId)) {
      setFormMessage("Choose an employee who has this process listed under Skills.");
      return;
    }
    const exists = data.assignments.some((item) => item.employeeId === employeeId && item.brandId === brandId && item.processIds.includes(processId));
    if (exists) {
      setFormMessage("This employee is already assigned to this brand and process.");
      return;
    }
    const saved = await addAssignment({ id: createClientId("assignment"), employeeId, brandId, processIds: [selectedProcessId], active: true });
    if (!saved) return;
    setShowForm(false);
  }

  async function createPod(event) {
    event.preventDefault();
    const name = podName.trim();
    if (name.length < 2) return;
    if (!await addPod({ id: createClientId("pod"), name })) return;
    await addAuditLog("Pod created", name);
    setPodName("");
    setShowPodForm(false);
  }

  async function assignPodLead(pod) {
    const currentLead = data.employees.find((person) => person.id === pod.leadEmployeeId || (person.podId === pod.id && person.name === pod.lead));
    const employeeId = leadSelections[pod.id] || currentLead?.id || "";
    if (!employeeId) {
      setLeadMessage(`Choose an active employee from ${pod.name}.`);
      return;
    }
    setLeadMessage("");
    setLeadSavingId(pod.id);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "Pod Lead", employeeId, podId: pod.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Pod Lead could not be assigned.");
      await loadWorkspace(false);
      setLeadMessage(result.warning || `${result.user.name} is now the lead for ${pod.name}.`);
    } catch (error) {
      setLeadMessage(error.message || "Pod Lead could not be assigned.");
    } finally {
      setLeadSavingId("");
    }
  }

  return <>
    <PageHeader eyebrow="WORKFORCE" title="Pods & assignments" description="See how your people are organized and where they work." action={<>{canManagePods&&<button className="button button-secondary" onClick={() => setShowPodForm(!showPodForm)}><Plus size={15} /> Add pod</button>}{canManageAssignments&&<button className="button button-primary" onClick={() => setShowForm(!showForm)}><Plus size={15} /> Add assignment</button>}</>} />
    {canManagePods&&showPodForm&&<form className="panel form-panel" onSubmit={createPod}><div className="form-title"><Users size={18}/><div><strong>Add an operational pod</strong><p>Create a pod before adding its team members.</p></div></div><div className="form-grid"><label>Pod name<input required minLength={2} value={podName} onChange={(event)=>setPodName(event.target.value)} placeholder="Pod name"/></label><button className="button button-primary form-submit" type="submit">Save pod</button></div></form>}
    {canManageAssignments&&showForm && <form className="panel form-panel" onSubmit={createAssignment}><div className="form-title"><Users size={18} /><div><strong>Assign a team member</strong><p>Only people with the selected process skill can be assigned.</p></div></div><div className="form-grid"><label>Employee<select required value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}><option value="">Choose an eligible employee</option>{eligibleEmployees.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label>Brand<select required value={brandId} onChange={(event) => changeBrand(event.target.value)}><option value="">Choose a brand</option>{activeBrands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></label><label>Process<select required value={selectedProcessId} onChange={(event) => changeProcess(event.target.value)}>{(selectedBrand?.processes||[]).filter((id)=>data.processes.some((item)=>item.id===id&&item.active!==false)).map((id) => {const process=data.processes.find((item)=>item.id===id);return <option key={id} value={id}>{process?.name}</option>;})}</select></label><button className="button button-primary form-submit" type="submit" disabled={!eligibleEmployees.length||!brandId||!selectedProcessId||!employeeId}>Save assignment</button></div>{!eligibleEmployees.length&&selectedProcessId&&<p className="form-help">No active employee has this process skill. Add it to an employee’s Skills first.</p>}{formMessage&&<p className="login-error" role="alert">{formMessage}</p>}</form>}
    {data.pods.length===0?<div className="panel empty-state"><strong>No pods have been created</strong><p>Create a pod before onboarding employees or brands.</p></div>:<div className="pod-grid">{data.pods.map((pod) => {
      const members = data.employees.filter((person) => person.podId === pod.id);
      const currentLead = members.find((person) => person.id === pod.leadEmployeeId || person.name === pod.lead);
      const selectedLeadId = leadSelections[pod.id] ?? currentLead?.id ?? "";
      return <section className="panel pod-card" key={pod.id}><div className="pod-card-heading"><div><p className="eyebrow">OPERATIONAL POD</p><h2>{pod.name}</h2></div><span className="pod-count">{members.length} people</span></div>{canManagePods && pod.active !== false && <div className="employee-row-actions"><button className="button button-secondary" onClick={() => managePod("PATCH", pod)}>Edit pod</button><button className="button button-secondary" onClick={() => managePod("DELETE", pod)}>Remove pod</button></div>}<div className="pod-lead"><Initials name={pod.lead || "Unassigned"} color="plum" /><div><small>Pod lead</small><strong>{pod.lead || "Not assigned"}</strong></div>{pod.lead?<StatusBadge tone="green">Lead assigned</StatusBadge>:<StatusBadge tone="amber">Lead required</StatusBadge>}</div>{canAssignPodLeads&&pod.active!==false&&<div className="pod-lead-assignment"><label>Choose an active employee from this pod<select value={selectedLeadId} onChange={(event)=>setLeadSelections((current)=>({...current,[pod.id]:event.target.value}))}><option value="">Choose employee</option>{members.filter((person)=>person.status==="Active").map((person)=><option key={person.id} value={person.id}>{person.name}</option>)}</select></label><button className="button button-secondary" type="button" onClick={()=>assignPodLead(pod)} disabled={leadSavingId===pod.id||!members.some((person)=>person.status==="Active")}>{leadSavingId===pod.id?"Saving…":pod.lead?"Update lead":"Assign Pod Lead"}</button></div>}<div className="pod-members">{members.map((person) => {const assigned = data.assignments.filter((item) => item.employeeId === person.id);return <div className="pod-member" key={person.id}><Initials name={person.name} /><span><strong>{person.name}</strong><small>{assigned.map((item) => data.brands.find((brand) => brand.id === item.brandId)?.name).filter(Boolean).join(", ") || "No brand assigned"}</small></span><span className="tag-list">{[...new Set(assigned.flatMap((item) => item.processIds))].slice(0, 2).map((id) => <i className="soft-tag" key={id}>{data.processes.find((item) => item.id === id)?.shortName}</i>)}</span></div>})}</div></section>;
    })}</div>}{podMessage && <p className="login-error" role="alert">{podMessage}</p>}{leadMessage&&<p className={leadSavingId?"form-help":"login-error"} role="status">{leadMessage}</p>}
    <section className="panel table-panel assignment-table"><SectionHeading title="Resource assignments" detail="Current employee, brand, and process relationships" /><div className="responsive-table"><table><thead><tr><th>Employee</th><th>Brand</th><th>Process</th><th>Pod</th><th>Status</th></tr></thead><tbody>{data.assignments.slice(0, 30).map((assignment) => {const employee=data.employees.find((item)=>item.id===assignment.employeeId);const brand=data.brands.find((item)=>item.id===assignment.brandId);return <tr key={assignment.id}><td>{employee?.name || "Unknown"}</td><td>{brand?.name || "Unknown"}</td><td>{assignment.processIds.map((id)=>data.processes.find((item)=>item.id===id)?.shortName).join(", ")}</td><td>{data.pods.find((pod)=>pod.id===employee?.podId)?.name || "—"}</td><td><StatusBadge tone="green">Active</StatusBadge></td></tr>})}</tbody></table></div></section>
  </>;
}
