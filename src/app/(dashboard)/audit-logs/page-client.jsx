"use client";

import { FileClock, Search } from "lucide-react";
import { useState } from "react";
import { useAppData } from "@/components/app-provider";
import { PageHeader, StatusBadge } from "@/components/ui/page-header";

export default function AuditLogsPage() {
  const { data } = useAppData();
  const [search, setSearch] = useState("");
  const rows = data.auditLogs.filter((item)=>`${item.action} ${item.detail} ${item.user}`.toLowerCase().includes(search.toLowerCase()));
  return <>
    <PageHeader eyebrow="MANAGE" title="Audit history" description="A timeline of important roster and workforce changes." action={<StatusBadge tone="blue">{data.auditLogs.length} events</StatusBadge>} />
    <section className="panel table-panel"><div className="table-toolbar"><div><strong>Recent activity</strong><p>Changes are recorded as they happen in this workspace.</p></div><label className="table-search"><Search size={15}/><input value={search} onChange={(event)=>setSearch(event.target.value)} placeholder="Search activity"/></label></div><div className="audit-list">{rows.length?rows.map((row)=><article className="audit-row" key={row.id}><span className="audit-icon"><FileClock size={16}/></span><div><strong>{row.action}</strong><p>{row.detail}</p><small>{row.user}</small></div><time>{row.time}</time></article>):<p className="empty-table">No audit entries found.</p>}</div></section>
  </>;
}
