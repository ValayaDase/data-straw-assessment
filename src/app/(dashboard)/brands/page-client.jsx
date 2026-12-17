"use client";

import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, CalendarDays, Plus, Users } from "lucide-react";
import { useState } from "react";
import { useAppData } from "@/components/app-provider";
import { createClientId } from "@/lib/client-id";
import { PageHeader, SectionHeading, StatusBadge } from "@/components/ui/page-header";

export default function BrandsPage() {
  const { data, user, addBrand, addProcess, addAuditLog, saveError } = useAppData();
  const canManageCatalog = user?.role === "Super Admin";
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [podIds, setPodIds] = useState([]);
  const [calendar, setCalendar] = useState("Weekdays");
  const [minimumStaff, setMinimumStaff] = useState(1);
  const [processIds, setProcessIds] = useState([]);
  const [showProcessForm, setShowProcessForm] = useState(false);
  const [processName, setProcessName] = useState("");
  const [shortName, setShortName] = useState("");
  const [processColor, setProcessColor] = useState("green");
  const [catalogMessage, setCatalogMessage] = useState("");
  const { loadWorkspace } = useAppData();

  async function changeCatalog(method, payload) {
    setCatalogMessage("");
    try {
      const response = await fetch("/api/catalog", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Catalog change could not be saved.");
      await loadWorkspace(false);
    } catch (error) { setCatalogMessage(error.message); }
  }

  async function editRecord(type, item) {
    const name = window.prompt(`Update ${type} name`, item.name);
    if (name === null || name.trim() === item.name) return;
    await changeCatalog("PATCH", { type, id: item.id, changes: { name: name.trim() } });
  }

  async function archiveRecord(type, item) {
    if (!window.confirm(`Remove ${item.name}? It will be archived and past roster history will stay available.`)) return;
    await changeCatalog("DELETE", { type, id: item.id });
  }

  async function createBrand(event) {
    event.preventDefault();
    if (!name.trim() || podIds.length === 0 || processIds.length === 0) return;
    const id = createClientId("brand");
    const brand = { id, name: name.trim(), initials: name.trim().split(" ").map((part)=>part[0]).join("").slice(0,2).toUpperCase(), color: "green", podId: podIds[0], podIds, calendar, processes: processIds, coverage: Number(minimumStaff) };
    if (!await addBrand(brand)) return;
    await addAuditLog("Brand created", brand.name);
    setName("");
    setProcessIds([]);
    setPodIds([]);
    setMinimumStaff(1);
    setShowForm(false);
  }

  async function createProcess(event) {
    event.preventDefault();
    const nameValue = processName.trim();
    const shortValue = shortName.trim().toUpperCase();
    if (!nameValue || !shortValue) return;
    const process = { id: createClientId("process"), name: nameValue, shortName: shortValue, color: processColor };
    if (!await addProcess(process)) return;
    await addAuditLog("Process created", process.name);
    setProcessName("");
    setShortName("");
    setShowProcessForm(false);
  }

  return <>
    <PageHeader eyebrow="WORKFORCE" title="Brands & processes" description="Set up client teams, operating calendars, and service lines." action={canManageCatalog&&<button className="button button-primary" onClick={() => setShowForm(!showForm)}><Plus size={15} /> Add brand</button>} />
    {canManageCatalog&&showForm&&<form className="panel form-panel" onSubmit={createBrand}><div className="form-title"><BriefcaseBusiness size={18}/><div><strong>Add a brand</strong><p>Choose its pods, daily staffing, calendar, and required processes.</p></div></div><div className="form-grid"><label>Brand name<input required value={name} onChange={(event)=>setName(event.target.value)} placeholder="Brand name"/></label><fieldset className="process-choice"><legend>Operational pods</legend>{data.pods.filter((pod)=>pod.active!==false).map((pod)=><label key={pod.id}><input type="checkbox" checked={podIds.includes(pod.id)} onChange={(event)=>setPodIds((current)=>event.target.checked?[...current,pod.id]:current.filter((id)=>id!==pod.id))}/>{pod.name}</label>)}{data.pods.filter((pod)=>pod.active!==false).length===0&&<small>Create a pod first.</small>}</fieldset><label>Minimum employees per process each day<input required type="number" min="1" max="100" value={minimumStaff} onChange={(event)=>setMinimumStaff(event.target.value)}/><small>Used to calculate daily coverage on every operating day.</small></label><label>Working calendar<select value={calendar} onChange={(event)=>setCalendar(event.target.value)}><option>Weekdays</option><option>No Sundays</option><option>365 days</option></select></label><fieldset className="process-choice"><legend>Required processes</legend>{data.processes.filter((process)=>process.active!==false).map((process)=><label key={process.id}><input type="checkbox" checked={processIds.includes(process.id)} onChange={(event)=>setProcessIds((current)=>event.target.checked?[...current,process.id]:current.filter((id)=>id!==process.id))}/>{process.name}</label>)}{data.processes.filter((process)=>process.active!==false).length===0&&<small>Create a process first.</small>}</fieldset><button className="button button-primary form-submit" type="submit" disabled={!podIds.length||processIds.length===0}>Save brand</button></div>{saveError&&<p className="login-error" role="alert">{saveError}</p>}</form>}
    {data.brands.length===0&&<div className="panel empty-state"><strong>No brands have been added</strong><p>Create at least one process and pod, then add your first brand.</p><Link href="/assignments" className="text-link">Create a pod <ArrowRight size={14}/></Link></div>}
    <div className="brand-cards">
      {data.brands.map((brand) => {
        const brandPods = data.pods.filter((item) => (brand.podIds || [brand.podId]).includes(item.id));
        const rule = data.workingRules.find((item) => item.brandId === brand.id);
        const teamSize = data.employees.filter((person) => person.brandIds.includes(brand.id)).length;
        return <article className="panel brand-card" key={brand.id}>
          <div className="brand-card-top"><span className={`brand-logo brand-${brand.color}`}>{brand.initials}</span><StatusBadge tone={brand.active === false ? "red" : "green"}>{brand.active === false ? "Archived" : "Active"}</StatusBadge></div>
          <h2>{brand.name}</h2><p className="brand-pod">{brandPods.map((pod) => pod.name).join(", ") || "No pod assigned"}</p>
          <div className="brand-meta"><span><BriefcaseBusiness size={14} /> {brand.processes.length} processes</span><span><CalendarDays size={14} /> {brand.calendar}</span><span><Users size={14} /> {rule?.minimumStaff || brand.coverage || 1} per process daily</span></div>
          <div className="brand-processes">{brand.processes.map((processId) => <span className="soft-tag" key={processId}>{data.processes.find((item) => item.id === processId)?.shortName}</span>)}</div>
          <div className="brand-card-footer"><span><Users size={14} /> {teamSize} assigned team members</span><Link href="/assignments" aria-label={`Manage ${brand.name} assignments`}><ArrowRight size={15} /></Link>{canManageCatalog && brand.active !== false && <><button className="button button-secondary" onClick={() => editRecord("brand", brand)}>Edit</button><button className="button button-secondary" onClick={() => archiveRecord("brand", brand)}>Remove</button></>}</div>
        </article>;
      })}
    </div>
    <section className="panel process-panel"><SectionHeading title="Business processes" detail="Shared process catalogue across all brands" action={canManageCatalog&&<button className="button button-secondary" onClick={()=>setShowProcessForm(!showProcessForm)}><Plus size={14}/> Add process</button>} />
      {canManageCatalog&&showProcessForm&&<form className="process-create-form" onSubmit={createProcess}><label>Process name<input required value={processName} onChange={(event)=>setProcessName(event.target.value)} placeholder="Process name"/></label><label>Short name<input required maxLength={8} value={shortName} onChange={(event)=>setShortName(event.target.value)} placeholder="Short name"/></label><label>Color<select value={processColor} onChange={(event)=>setProcessColor(event.target.value)}><option value="green">Green</option><option value="blue">Blue</option><option value="violet">Violet</option><option value="amber">Amber</option></select></label><button className="button button-primary" type="submit">Save process</button></form>}
      {catalogMessage && <p className="login-error" role="alert">{catalogMessage}</p>}
      {data.processes.length===0?<div className="empty-table">No processes have been added yet.</div>:<div className="process-grid">{data.processes.map((process) => <div className="process-item" key={process.id}><span className={`process-icon ${process.color}`}>{process.shortName}</span><div><strong>{process.name}</strong><small>{process.active === false ? "Archived" : `Used by ${data.brands.filter((brand) => brand.processes.includes(process.id)).length} brands`}</small></div>{canManageCatalog && process.active !== false && <div><button className="button button-secondary" onClick={() => editRecord("process", process)}>Edit</button> <button className="button button-secondary" onClick={() => archiveRecord("process", process)}>Remove</button></div>}</div>)}</div>}
    </section>
  </>;
}
