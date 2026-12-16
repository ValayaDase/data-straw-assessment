"use client";

import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, CalendarDays, Plus, Users } from "lucide-react";
import { useState } from "react";
import { useAppData } from "@/components/app-provider";
import { createClientId } from "@/lib/client-id";
import { PageHeader, SectionHeading, StatusBadge } from "@/components/ui/page-header";

export default function BrandsPage() {
  const { data, addBrand, addProcess, addAuditLog } = useAppData();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [podId, setPodId] = useState(data.pods[0]?.id || "");
  const [calendar, setCalendar] = useState("Weekdays");
  const [processIds, setProcessIds] = useState([]);
  const [showProcessForm, setShowProcessForm] = useState(false);
  const [processName, setProcessName] = useState("");
  const [shortName, setShortName] = useState("");
  const [processColor, setProcessColor] = useState("green");

  async function createBrand(event) {
    event.preventDefault();
    if (!name.trim() || !podId || processIds.length === 0) return;
    const id = createClientId("brand");
    const brand = { id, name: name.trim(), initials: name.trim().split(" ").map((part)=>part[0]).join("").slice(0,2).toUpperCase(), color: "green", podId, calendar, processes: processIds, coverage: 1 };
    if (!await addBrand(brand)) return;
    await addAuditLog("Brand created", brand.name);
    setName("");
    setProcessIds([]);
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
    <PageHeader eyebrow="WORKFORCE" title="Brands & processes" description="Set up client teams, operating calendars, and service lines." action={<button className="button button-primary" onClick={() => setShowForm(!showForm)}><Plus size={15} /> Add brand</button>} />
    {showForm&&<form className="panel form-panel" onSubmit={createBrand}><div className="form-title"><BriefcaseBusiness size={18}/><div><strong>Add a brand</strong><p>Choose a calendar and the processes this brand needs.</p></div></div><div className="form-grid"><label>Brand name<input required value={name} onChange={(event)=>setName(event.target.value)} placeholder="Brand name"/></label><label>Operational pod<select required value={podId} onChange={(event)=>setPodId(event.target.value)}><option value="">Choose a pod</option>{data.pods.map((pod)=><option key={pod.id} value={pod.id}>{pod.name}</option>)}</select></label><label>Working calendar<select value={calendar} onChange={(event)=>setCalendar(event.target.value)}><option>Weekdays</option><option>No Sundays</option><option>365 days</option></select></label><fieldset className="process-choice"><legend>Required processes</legend>{data.processes.map((process)=><label key={process.id}><input type="checkbox" checked={processIds.includes(process.id)} onChange={(event)=>setProcessIds((current)=>event.target.checked?[...current,process.id]:current.filter((id)=>id!==process.id))}/>{process.name}</label>)}{data.processes.length===0&&<small>Create a process first.</small>}</fieldset><button className="button button-primary form-submit" type="submit" disabled={!podId||processIds.length===0}>Save brand</button></div></form>}
    {data.brands.length===0&&<div className="panel empty-state"><strong>No brands have been added</strong><p>Create at least one process and pod, then add your first brand.</p><Link href="/assignments" className="text-link">Create a pod <ArrowRight size={14}/></Link></div>}
    <div className="brand-cards">
      {data.brands.map((brand) => {
        const pod = data.pods.find((item) => item.id === brand.podId);
        const teamSize = data.employees.filter((person) => person.brandIds.includes(brand.id)).length;
        return <article className="panel brand-card" key={brand.id}>
          <div className="brand-card-top"><span className={`brand-logo brand-${brand.color}`}>{brand.initials}</span><StatusBadge tone="green">Active</StatusBadge></div>
          <h2>{brand.name}</h2><p className="brand-pod">{pod?.name || "No pod assigned"}</p>
          <div className="brand-meta"><span><BriefcaseBusiness size={14} /> {brand.processes.length} processes</span><span><CalendarDays size={14} /> {brand.calendar}</span></div>
          <div className="brand-processes">{brand.processes.map((processId) => <span className="soft-tag" key={processId}>{data.processes.find((item) => item.id === processId)?.shortName}</span>)}</div>
          <div className="brand-card-footer"><span><Users size={14} /> {teamSize} assigned team members</span><Link href="/assignments" aria-label={`Manage ${brand.name} assignments`}><ArrowRight size={15} /></Link></div>
        </article>;
      })}
    </div>
    <section className="panel process-panel"><SectionHeading title="Business processes" detail="Shared process catalogue across all brands" action={<button className="button button-secondary" onClick={()=>setShowProcessForm(!showProcessForm)}><Plus size={14}/> Add process</button>} />
      {showProcessForm&&<form className="process-create-form" onSubmit={createProcess}><label>Process name<input required value={processName} onChange={(event)=>setProcessName(event.target.value)} placeholder="Process name"/></label><label>Short name<input required maxLength={8} value={shortName} onChange={(event)=>setShortName(event.target.value)} placeholder="Short name"/></label><label>Color<select value={processColor} onChange={(event)=>setProcessColor(event.target.value)}><option value="green">Green</option><option value="blue">Blue</option><option value="violet">Violet</option><option value="amber">Amber</option></select></label><button className="button button-primary" type="submit">Save process</button></form>}
      {data.processes.length===0?<div className="empty-table">No processes have been added yet.</div>:<div className="process-grid">{data.processes.map((process) => <div className="process-item" key={process.id}><span className={`process-icon ${process.color}`}>{process.shortName}</span><div><strong>{process.name}</strong><small>Used by {data.brands.filter((brand) => brand.processes.includes(process.id)).length} brands</small></div></div>)}</div>}
    </section>
  </>;
}
