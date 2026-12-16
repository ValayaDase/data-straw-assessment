"use client";

import { useState } from "react";
import { Plus, Users } from "lucide-react";
import { useAppData } from "@/components/app-provider";
import { Initials, PageHeader, SectionHeading, StatusBadge } from "@/components/ui/page-header";
import { createClientId } from "@/lib/client-id";

export default function AssignmentsPage() {
  const { data, addAssignment, addAuditLog, addPod } = useAppData();
  const [employeeId, setEmployeeId] = useState(data.employees[0]?.id || "");
  const [brandId, setBrandId] = useState(data.brands[0]?.id || "");
  const [processId, setProcessId] = useState(data.processes[0]?.id || "");
  const [showForm, setShowForm] = useState(false);
  const [showPodForm, setShowPodForm] = useState(false);
  const [podName, setPodName] = useState("");

  async function createAssignment(event) {
    event.preventDefault();
    const exists = data.assignments.some((item) => item.employeeId === employeeId && item.brandId === brandId && item.processIds.includes(processId));
    if (exists) return;
    const saved = await addAssignment({ id: createClientId("assignment"), employeeId, brandId, processIds: [processId], active: true });
    if (!saved) return;
    await addAuditLog("Resource assignment added", `${data.employees.find((item) => item.id === employeeId)?.name} · ${data.brands.find((item) => item.id === brandId)?.name}`);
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

  const selectedBrand = data.brands.find((brand) => brand.id === brandId);
  const eligibleEmployees = data.employees.filter((person) => person.status === "Active" && person.skills.includes(processId));

  return <>
    <PageHeader eyebrow="WORKFORCE" title="Pods & assignments" description="See how your people are organized and where they work." action={<><button className="button button-secondary" onClick={() => setShowPodForm(!showPodForm)}><Plus size={15} /> Add pod</button><button className="button button-primary" onClick={() => setShowForm(!showForm)}><Plus size={15} /> Add assignment</button></>} />
    {showPodForm&&<form className="panel form-panel" onSubmit={createPod}><div className="form-title"><Users size={18}/><div><strong>Add an operational pod</strong><p>Create a pod before adding its team members.</p></div></div><div className="form-grid"><label>Pod name<input required minLength={2} value={podName} onChange={(event)=>setPodName(event.target.value)} placeholder="Pod name"/></label><button className="button button-primary form-submit" type="submit">Save pod</button></div></form>}
    {showForm && <form className="panel form-panel" onSubmit={createAssignment}><div className="form-title"><Users size={18} /><div><strong>Assign a team member</strong><p>Only people with the selected process skill can be assigned.</p></div></div><div className="form-grid"><label>Employee<select required value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}>{eligibleEmployees.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label>Brand<select required value={brandId} onChange={(event) => { const nextBrand = data.brands.find((brand) => brand.id === event.target.value);setBrandId(event.target.value);if(nextBrand&&!nextBrand.processes.includes(processId))setProcessId(nextBrand.processes[0] || ""); }}>{data.brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></label><label>Process<select required value={processId} onChange={(event) => setProcessId(event.target.value)}>{(selectedBrand?.processes||[]).map((id) => {const process=data.processes.find((item)=>item.id===id);return <option key={id} value={id}>{process?.name}</option>;})}</select></label><button className="button button-primary form-submit" type="submit" disabled={!eligibleEmployees.length||!brandId||!processId}>Save assignment</button></div></form>}
    {data.pods.length===0?<div className="panel empty-state"><strong>No pods have been created</strong><p>Create a pod before onboarding employees or brands.</p></div>:<div className="pod-grid">{data.pods.map((pod) => {
      const members = data.employees.filter((person) => person.podId === pod.id);
      return <section className="panel pod-card" key={pod.id}><div className="pod-card-heading"><div><p className="eyebrow">OPERATIONAL POD</p><h2>{pod.name}</h2></div><span className="pod-count">{members.length} people</span></div><div className="pod-lead"><Initials name={pod.lead || "Unassigned"} color="plum" /><div><small>Pod lead</small><strong>{pod.lead || "Not assigned"}</strong></div>{pod.lead&&<StatusBadge tone="blue">Lead</StatusBadge>}</div><div className="pod-members">{members.map((person) => {const assigned = data.assignments.filter((item) => item.employeeId === person.id);return <div className="pod-member" key={person.id}><Initials name={person.name} /><span><strong>{person.name}</strong><small>{assigned.map((item) => data.brands.find((brand) => brand.id === item.brandId)?.name).filter(Boolean).join(", ") || "No brand assigned"}</small></span><span className="tag-list">{[...new Set(assigned.flatMap((item) => item.processIds))].slice(0, 2).map((id) => <i className="soft-tag" key={id}>{data.processes.find((item) => item.id === id)?.shortName}</i>)}</span></div>})}</div></section>;
    })}</div>}
    <section className="panel table-panel assignment-table"><SectionHeading title="Resource assignments" detail="Current employee, brand, and process relationships" /><div className="responsive-table"><table><thead><tr><th>Employee</th><th>Brand</th><th>Process</th><th>Pod</th><th>Status</th></tr></thead><tbody>{data.assignments.slice(0, 30).map((assignment) => {const employee=data.employees.find((item)=>item.id===assignment.employeeId);const brand=data.brands.find((item)=>item.id===assignment.brandId);return <tr key={assignment.id}><td>{employee?.name || "Unknown"}</td><td>{brand?.name || "Unknown"}</td><td>{assignment.processIds.map((id)=>data.processes.find((item)=>item.id===id)?.shortName).join(", ")}</td><td>{data.pods.find((pod)=>pod.id===employee?.podId)?.name || "—"}</td><td><StatusBadge tone="green">Active</StatusBadge></td></tr>})}</tbody></table></div></section>
  </>;
}
