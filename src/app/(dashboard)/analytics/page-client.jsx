"use client";

import Link from "next/link";
import { ArrowRight, BarChart3, CalendarDays, Target, Users } from "lucide-react";
import { useAppData } from "@/components/app-provider";
import { MetricCard, PageHeader, SectionHeading, StatusBadge } from "@/components/ui/page-header";

export default function AnalyticsPage() {
  const { data } = useAppData();
  const active = data.employees.filter((person)=>person.status==="Active").length;
  const processCounts = data.processes.map((process)=>({process,count:data.assignments.filter((assignment)=>assignment.active&&assignment.processIds.includes(process.id)).length}));
  const maxCount = Math.max(...processCounts.map((item)=>item.count),1);
  const rosterNeeds = data.roster.coverageNeeds||[];
  const coverage = rosterNeeds.length?Math.min(100,Math.round(data.roster.entries.length/rosterNeeds.reduce((sum,item)=>sum+item.minimumStaff,0)*100)):0;
  return <>
    <PageHeader eyebrow="INSIGHTS" title="Analytics" description="A view of workforce capacity and roster health." action={<span className="inline-note"><CalendarDays size={15}/> {data.roster.entries.length?`${data.roster.month+1}/${data.roster.year} roster`:"No roster generated"}</span>} />
    <div className="metric-grid"><MetricCard label="Active workforce" value={active} note={`Across ${data.pods.length} pods`} icon={Users} tone="blue"/><MetricCard label="Active brands" value={data.brands.length} note="Configured client teams" icon={Target} tone="green"/><MetricCard label="Process assignments" value={data.assignments.length} note="Current resource links" icon={BarChart3} tone="violet"/><MetricCard label="Roster coverage" value={rosterNeeds.length?`${coverage}%`:"—"} note="For the selected draft" icon={CalendarDays} tone="amber"/></div>
    <div className="analytics-grid"><section className="panel"><SectionHeading title="Resource distribution" detail="Current assignments by process"/>{processCounts.length===0?<div className="empty-table">No processes have been added yet.</div>:processCounts.map(({process,count})=><div className="analytics-bar-row" key={process.id}><div><span className={`process-icon ${process.color}`}>{process.shortName}</span><strong>{process.name}</strong><small>{count} assignments</small></div><i><b style={{width:`${count?Math.max(5,Math.round(count/maxCount*100)):0}%`}}/></i></div>)}</section><section className="panel"><SectionHeading title="Brand operating calendars" detail="Days each client team is open"/>{data.brands.length===0?<div className="empty-table">No brands have been added yet.</div>:data.brands.map((brand)=><div className="calendar-summary-row" key={brand.id}><span className={`brand-logo brand-${brand.color}`}>{brand.initials}</span><strong>{brand.name}</strong><span>{brand.calendar}</span><StatusBadge tone={brand.calendar==="365 days"?"green":"blue"}>{brand.calendar==="365 days"?"7 days":"Weekdays"}</StatusBadge></div>)}</section></div>
    <div className="analytics-footer"><p>Coverage rates use generated roster entries and configured minimum staffing. Generate a roster to see this month’s results.</p><Link href="/roster" className="text-link">Open monthly roster <ArrowRight size={14}/></Link></div>
  </>;
}
