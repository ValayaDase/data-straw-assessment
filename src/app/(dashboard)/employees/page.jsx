"use client";

import { useMemo, useState } from "react";
import { Download, Plus, Search, SlidersHorizontal, UserRoundPlus } from "lucide-react";
import { PageHeader, Initials, StatusBadge } from "@/components/ui/page-header";
import { useAppData } from "@/components/app-provider";
import { createClientId } from "@/lib/client-id";

export default function EmployeesPage() {
  const { data, addEmployee, addAuditLog } = useAppData();
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("");
  const [podId, setPodId] = useState(data.pods[0]?.id || "");
  const [skills, setSkills] = useState([]);

  const employees = useMemo(() => {
    return data.employees.filter((person) => {
      const query = search.toLowerCase();
      return person.name.toLowerCase().includes(query) || person.email.toLowerCase().includes(query);
    });
  }, [data.employees, search]);

  async function createEmployee(event) {
    event.preventDefault();
    if (!name.trim() || !email.trim() || !podId || skills.length === 0) return;
    const employee = {
      id: createClientId("emp"),
      name: name.trim(),
      email: email.trim(),
      role: role.trim(),
      podId,
      status: "Active",
      skills,
      brandIds: [],
      weeklyOff: 0,
      preferredDaysOff: [],
      maxDaysPerWeek: 5,
    };
    if (!await addEmployee(employee)) return;
    await addAuditLog("Employee added", employee.name);
    setName("");
    setEmail("");
    setRole("");
    setSkills([]);
    setShowForm(false);
  }

  return (
    <>
      <PageHeader
        eyebrow="WORKFORCE"
        title="Employees"
        description="Manage your people, their skills, and team assignments."
        action={<button className="button button-primary" onClick={() => setShowForm(!showForm)}><Plus size={15} /> Add employee</button>}
      />
      {showForm && (
        <form className="panel form-panel" onSubmit={createEmployee}>
          <div className="form-title"><UserRoundPlus size={18} /><div><strong>Add an employee</strong><p>They’ll be added to the active workforce.</p></div></div>
          <div className="form-grid">
            <label>Full name<input required value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Anika Shah" /></label>
            <label>Work email<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" /></label>
            <label>Job title<input required value={role} onChange={(event) => setRole(event.target.value)} placeholder="Job title" /></label>
            <label>Pod<select required value={podId} onChange={(event) => setPodId(event.target.value)}><option value="">Choose a pod</option>{data.pods.map((pod) => <option key={pod.id} value={pod.id}>{pod.name}</option>)}</select></label>
            <fieldset className="process-choice"><legend>Skills</legend>{data.processes.map((process)=><label key={process.id}><input type="checkbox" checked={skills.includes(process.id)} onChange={(event)=>setSkills((current)=>event.target.checked?[...current,process.id]:current.filter((id)=>id!==process.id))}/>{process.name}</label>)}{data.processes.length===0&&<small>Create a process first.</small>}</fieldset>
            <button className="button button-primary form-submit" type="submit" disabled={!podId||skills.length===0}>Save employee</button>
          </div>
        </form>
      )}
      <section className="panel table-panel">
        <div className="table-toolbar">
          <div><strong>{data.employees.length} team members</strong><p>People across {data.pods.length} operational pods</p></div>
          <div className="toolbar-actions">
            <label className="table-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search employees" /></label>
            <button className="button button-secondary" onClick={() => setSearch("")}><SlidersHorizontal size={14} /> Filter</button>
            <button className="button button-secondary" onClick={() => window.print()}><Download size={14} /> Export</button>
          </div>
        </div>
        <div className="responsive-table"><table>
          <thead><tr><th>Employee</th><th>Role</th><th>Pod</th><th>Skills</th><th>Brands</th><th>Status</th></tr></thead>
          <tbody>{employees.map((person) => {
            const pod = data.pods.find((item) => item.id === person.podId);
            return <tr key={person.id}>
              <td><div className="employee-cell"><Initials name={person.name} color="plum" /><span><strong>{person.name}</strong><small>{person.email}</small></span></div></td>
              <td>{person.role}</td><td>{pod?.name || "Unassigned"}</td>
              <td><div className="tag-list">{person.skills.map((skill) => <span className="soft-tag" key={skill}>{data.processes.find((item) => item.id === skill)?.shortName || skill}</span>)}</div></td>
              <td>{person.brandIds.length || "—"}</td>
              <td><StatusBadge tone={person.status === "Active" ? "green" : "amber"}>{person.status}</StatusBadge></td>
            </tr>;
          })}</tbody>
        </table></div>
        {employees.length === 0 && <div className="empty-table">{data.employees.length ? "No employees match that search." : "No employees have been added yet."}</div>}
        <div className="table-footer"><span>Showing {employees.length} of {data.employees.length} employees</span><span>Live workspace records</span></div>
      </section>
    </>
  );
}
