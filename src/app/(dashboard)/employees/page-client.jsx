"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileSpreadsheet, Pencil, Plus, Search, UserRoundMinus, UserRoundPlus, X } from "lucide-react";
import { PageHeader, Initials, StatusBadge } from "@/components/ui/page-header";
import { useAppData } from "@/components/app-provider";
import { createClientId } from "@/lib/client-id";

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const templateHeader = "name,email,jobTitle,podName,skills,brands,weeklyOff,preferredDaysOff,maxDaysPerWeek";

function splitList(value) {
  return String(value || "").split(/[|;,\n]+/).map((item) => item.trim()).filter(Boolean);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"' && quoted && text[index + 1] === '"') { value += '"'; index += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(value.trim()); value = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(value.trim());
      if (row.some(Boolean)) rows.push(row);
      row = []; value = "";
    } else value += char;
  }
  row.push(value.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function csvEmployeeRows(text) {
  const [header = [], ...rows] = parseCsv(text);
  const indexes = Object.fromEntries(header.map((name, index) => [name.trim().replace(/^\uFEFF/, "").toLowerCase(), index]));
  const required = ["name", "email", "jobtitle"];
  const missing = required.filter((name) => indexes[name] === undefined);
  const skillColumns = Object.keys(indexes).filter((name) => /^skills?[\s_-]*\d+$/.test(name));
  if (missing.length) throw new Error(`Missing required columns: ${missing.join(", ")}.`);
  return rows.map((row) => {
    const get = (key) => row[indexes[key]] || "";
    const employeeSkills = [...splitList(get("skills")), ...skillColumns.flatMap((key) => splitList(get(key)))];
    return {
      name: get("name"),
      email: get("email"),
      jobTitle: get("jobtitle"),
      podName: get("podname"),
      skills: [...new Set(employeeSkills)],
      brands: splitList(get("brands")),
      weeklyOff: Number(get("weeklyoff") || 0),
      preferredDaysOff: splitList(get("preferreddaysoff")).map(Number),
      maxDaysPerWeek: Number(get("maxdaysperweek") || 5),
    };
  });
}

function saveTemplate() {
  const content = `${templateHeader}\n`;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  link.download = "employee-import-template.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

function emptyEditForm(person) {
  return {
    email: person.email,
    role: person.role,
    podId: person.podId || "",
    skills: [...(person.skills || [])],
    brandIds: [...(person.brandIds || [])],
    status: person.status,
    weeklyOff: person.weeklyOff,
    preferredDaysOff: [...(person.preferredDaysOff || [])],
    maxDaysPerWeek: person.maxDaysPerWeek,
  };
}

export default function EmployeesPage() {
  const { data, user, loadWorkspace } = useAppData();
  const canManageEmployees = ["Super Admin", "Operations Manager", "Pod Lead"].includes(user?.role);
  const fileRef = useRef(null);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("");
  const [podId, setPodId] = useState("");
  const [skills, setSkills] = useState([]);
  const [brandIds, setBrandIds] = useState([]);
  const [weeklyOff, setWeeklyOff] = useState(0);
  const [preferredDaysOff, setPreferredDaysOff] = useState([]);
  const [maxDaysPerWeek, setMaxDaysPerWeek] = useState(5);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [credentials, setCredentials] = useState([]);
  const [linkedEmployeeIds, setLinkedEmployeeIds] = useState(null);
  const [importErrors, setImportErrors] = useState([]);
  const [editPerson, setEditPerson] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [editError, setEditError] = useState("");

  const employees = useMemo(() => {
    const query = search.toLowerCase();
    return data.employees.filter((person) => person.name.toLowerCase().includes(query) || person.email.toLowerCase().includes(query));
  }, [data.employees, search]);

  useEffect(() => {
    if (!canManageEmployees) return;
    fetch("/api/admin/employees")
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Employee account status could not be loaded.");
        setLinkedEmployeeIds(result.linkedEmployeeIds || []);
      })
      .catch((error) => setFormError(error.message || "Employee account status could not be loaded."));
  }, [canManageEmployees]);

  function resetForm() {
    setName(""); setEmail(""); setRole(""); setPodId("");
    setSkills([]); setBrandIds([]); setWeeklyOff(0); setPreferredDaysOff([]); setMaxDaysPerWeek(5);
  }

  async function submitEmployees(records) {
    setBusy(true); setFormError(""); setImportErrors([]); setCredentials([]);
    try {
      const response = await fetch("/api/admin/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employees: records }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Employees could not be saved.");
      setCredentials(result.created || []);
      if (result.created?.length) setLinkedEmployeeIds((current) => [...new Set([...(current || []), ...result.created.map((item) => item.id)])]);
      setImportErrors(records.length === 1 ? [] : result.errors || []);
      if (records.length === 1 && result.errors?.length) setFormError(result.errors[0].error);
      else if (result.warning) setFormError(result.warning);
      if (result.created?.length) await loadWorkspace(false);
      if (!records.length) setFormError("Choose at least one employee row.");
      if (result.created?.length && records.length === 1) {
        resetForm();
        setShowForm(false);
      }
    } catch (error) {
      setFormError(error.message || "Employees could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function createEmployee(event) {
    event.preventDefault();
    await submitEmployees([{
      name, email, jobTitle: role, podName: user.role === "Pod Lead" ? data.pods[0]?.name || "" : data.pods.find((pod) => pod.id === podId)?.name || "",
      skills, brands: user.role === "Pod Lead" ? [] : brandIds.map((id) => data.brands.find((brand) => brand.id === id)?.name).filter(Boolean),
      weeklyOff: Number(weeklyOff), preferredDaysOff, maxDaysPerWeek: Number(maxDaysPerWeek),
    }]);
  }

  async function importEmployees(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      if (!file.name.toLowerCase().endsWith(".csv")) throw new Error("Export your Excel sheet as CSV UTF-8, then choose the .csv file.");
      const rows = csvEmployeeRows(await file.text());
      await submitEmployees(rows);
    } catch (error) {
      setFormError(error.message || "The import file could not be read.");
    }
  }

  async function saveEmployeeChanges(event) {
    event.preventDefault();
    setEditError("");
    setBusy(true);
    try {
      const response = await fetch("/api/admin/employees", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: editPerson.id, changes: user.role === "Pod Lead"
          ? { role: editForm.role, skills: editForm.skills, status: editForm.status, weeklyOff: Number(editForm.weeklyOff), preferredDaysOff: editForm.preferredDaysOff, maxDaysPerWeek: Number(editForm.maxDaysPerWeek) }
          : { ...editForm, weeklyOff: Number(editForm.weeklyOff), maxDaysPerWeek: Number(editForm.maxDaysPerWeek) } }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Employee could not be updated.");
      setEditPerson(null); setEditForm(null);
      if (result.warning) setFormError(result.warning);
      await loadWorkspace(false);
    } catch (error) {
      setEditError(error.message || "Employee could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function createLoginForEmployee(person) {
    setFormError(""); setCredentials([]); setBusy(true);
    try {
      const response = await fetch("/api/admin/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeIds: [person.id] }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Employee login could not be created.");
      if (result.errors?.length) throw new Error(result.errors[0].error);
      setCredentials(result.created || []);
      setLinkedEmployeeIds((current) => [...new Set([...(current || []), person.id])]);
    } catch (error) {
      setFormError(error.message || "Employee login could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function removeEmployee(person) {
    if (!window.confirm(`Remove ${person.name} from this pod? Their employee history will be kept and their login will be disabled.`)) return;
    setFormError(""); setBusy(true);
    try {
      const response = await fetch(`/api/admin/employees?id=${encodeURIComponent(person.id)}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Employee could not be removed.");
      if (result.warning) setFormError(result.warning);
      setLinkedEmployeeIds((current) => (current || []).filter((id) => id !== person.id));
      await loadWorkspace(false);
    } catch (error) {
      setFormError(error.message || "Employee could not be removed.");
    } finally {
      setBusy(false);
    }
  }

  function toggleValue(value, selected, update) {
    update(selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value]);
  }

  return <>
    <PageHeader
      eyebrow="WORKFORCE"
      title="Employees"
      description="Add or import employees, manage their work details, and give each person a login."
      action={canManageEmployees && <><button className="button button-secondary" onClick={() => fileRef.current?.click()}><FileSpreadsheet size={15} /> Import Excel CSV</button><button className="button button-primary" onClick={() => { setShowForm(!showForm); setFormError(""); }}><Plus size={15} /> Add employee</button><input ref={fileRef} hidden type="file" accept=".csv,text/csv" onChange={importEmployees} /></>}
    />
    {formError && <p className="login-error employee-message" role="alert">{formError}</p>}
    {credentials.length > 0 && <section className="panel credential-panel"><div><strong>Employee login created</strong><p>Copy these temporary passwords now. They are shown only in this screen and are not emailed.</p></div><div className="credential-list">{credentials.map((item) => <div key={item.id}><strong>{item.name}</strong><span>{item.email}</span><code>{item.temporaryPassword}</code></div>)}</div></section>}
    {importErrors.length > 0 && <section className="panel import-errors"><strong>Some rows need attention</strong>{importErrors.map((item) => <p key={`${item.row}-${item.name}`}>Row {item.row + 1} · {item.name}: {item.error}</p>)}</section>}
    {canManageEmployees && showForm && <form className="panel form-panel employee-create-panel" onSubmit={createEmployee}>
      <div className="form-title"><UserRoundPlus size={18} /><div><strong>Add an employee and login</strong><p>Pod, brands, and skills can stay blank. Operations can assign the employee later.</p></div></div>
      <div className="form-grid">
        <label>Full name<input required minLength={2} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Anika Shah" /></label>
        <label>Work email<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" /></label>
        <label>Job title<input required value={role} onChange={(event) => setRole(event.target.value)} placeholder="e.g. Operations Associate" /></label>
        {user.role === "Pod Lead" ? <label>Your pod<input disabled value={data.pods[0]?.name || "Pod not linked"} /></label> : <label>Pod<select value={podId} onChange={(event) => setPodId(event.target.value)}><option value="">Unassigned for now</option>{data.pods.map((pod) => <option key={pod.id} value={pod.id}>{pod.name}</option>)}</select></label>}
        <fieldset className="process-choice"><legend>Skills</legend>{data.processes.map((process) => <label key={process.id}><input type="checkbox" checked={skills.includes(process.id)} onChange={() => toggleValue(process.id, skills, setSkills)} />{process.name}</label>)}{data.processes.length === 0 && <small>Create a process first, or leave skills blank for now.</small>}{data.processes.length > 0 && skills.length === 0 && <small>Leave blank until Operations assigns skills.</small>}</fieldset>
        {user.role !== "Pod Lead" && <fieldset className="process-choice"><legend>Brands (optional)</legend>{data.brands.map((brand) => <label key={brand.id}><input type="checkbox" checked={brandIds.includes(brand.id)} onChange={() => toggleValue(brand.id, brandIds, setBrandIds)} />{brand.name}</label>)}{data.brands.length === 0 && <small>Create a brand first.</small>}</fieldset>}
        <label>Weekly day off<select value={weeklyOff} onChange={(event) => setWeeklyOff(event.target.value)}>{days.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label>
        <label>Preferred days off<select multiple value={preferredDaysOff.map(String)} onChange={(event) => setPreferredDaysOff([...event.target.selectedOptions].map((option) => Number(option.value)))}>{days.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label>
        <label>Maximum work days per week<input type="number" min="1" max="7" value={maxDaysPerWeek} onChange={(event) => setMaxDaysPerWeek(event.target.value)} /></label>
        <button className="button button-primary form-submit" type="submit" disabled={busy}>{busy ? "Saving…" : "Save employee & create login"}</button>
      </div>
      <p className="generated-password-note">Temporary password is generated as <code>name@company{new Date().getFullYear()}</code>. Copy it from the confirmation after saving.</p>
    </form>}
    {canManageEmployees && <section className="panel employee-import-guide">
      <div><FileSpreadsheet size={18} /><span><strong>Bulk add from Excel</strong><small>Use the template, fill one employee per row, then export it as CSV UTF-8.</small></span><button className="button button-secondary" type="button" onClick={saveTemplate}><Download size={14} /> Download template</button></div>
      <p><b>Required columns:</b> name, email, jobTitle. Optional: podName, skills (or skill1, skill2), brands, weeklyOff, preferredDaysOff, maxDaysPerWeek. Optional cells can stay empty.</p>
      <p>{user.role === "Pod Lead" ? "Your pod is applied automatically. Leave skills and brands empty for the Operations Manager to assign later." : "Use exact existing process and brand names. Add multiple skills in the skills cell separated by |, ;, or commas (quote comma-separated CSV cells), or use skill1, skill2, etc. columns. Pod, skills, and brands can be blank; Operations Manager can assign them later. Days use numbers 0–6 (Sunday–Saturday). Each imported employee gets a login and generated temporary password."}</p>
    </section>}
    <section className="panel table-panel">
      <div className="table-toolbar">
        <div><strong>{data.employees.length} team members</strong><p>People across {data.pods.length} operational pods</p></div>
        <div className="toolbar-actions"><label className="table-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search employees" /></label><button className="button button-secondary" onClick={() => window.print()}><Download size={14} /> Export</button></div>
      </div>
      <div className="responsive-table"><table>
        <thead><tr><th>Employee</th><th>Job title</th><th>Pod</th><th>Skills</th><th>Brands</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>{employees.map((person) => {
          const pod = data.pods.find((item) => item.id === person.podId);
          return <tr key={person.id}>
            <td><div className="employee-cell"><Initials name={person.name} color="plum" /><span><strong>{person.name}</strong><small>{person.email}</small></span></div></td>
            <td>{person.role}</td><td>{pod?.name || "Unassigned"}</td>
            <td><div className="tag-list">{(person.skills || []).map((skill) => <span className="soft-tag" key={skill}>{data.processes.find((item) => item.id === skill)?.shortName || skill}</span>)}{!(person.skills || []).length && <span className="muted-cell">Skills not assigned</span>}</div></td>
            <td>{(person.brandIds || []).map((id) => data.brands.find((brand) => brand.id === id)?.name).filter(Boolean).join(", ") || "—"}</td>
            <td><StatusBadge tone={person.status === "Active" ? "green" : "amber"}>{person.status}</StatusBadge></td>
            <td>{canManageEmployees && <div className="employee-row-actions">{linkedEmployeeIds && !linkedEmployeeIds.includes(person.id) && <button className="button button-secondary employee-edit-button" disabled={busy} onClick={() => createLoginForEmployee(person)}><UserRoundPlus size={14} /> Create login</button>}<button className="button button-secondary employee-edit-button" onClick={() => { setEditPerson(person); setEditForm(emptyEditForm(person)); setEditError(""); }}><Pencil size={14} /> Edit</button><button className="button button-secondary employee-edit-button" disabled={busy} onClick={() => removeEmployee(person)}><UserRoundMinus size={14} /> Remove</button></div>}</td>
          </tr>;
        })}</tbody>
      </table></div>
      {employees.length === 0 && <div className="empty-table">{data.employees.length ? "No employees match that search." : "No employees have been added yet."}</div>}
      <div className="table-footer"><span>Showing {employees.length} of {data.employees.length} employees</span><span>Live workspace records</span></div>
    </section>
    {canManageEmployees && editPerson && editForm && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditPerson(null); }}><form className="panel employee-edit-modal" onSubmit={saveEmployeeChanges}>
      <div className="employee-modal-heading"><div><strong>Edit employee details</strong><p>Name and password stay unchanged. Email updates the employee’s login too.</p></div><button type="button" className="icon-button" aria-label="Close" onClick={() => setEditPerson(null)}><X size={17} /></button></div>
      <div className="form-grid">
        <label>Full name<input disabled value={editPerson.name} /></label>
        {user.role !== "Pod Lead" && <label>Work email<input required type="email" value={editForm.email} onChange={(event) => setEditForm({ ...editForm, email: event.target.value })} /></label>}
        <label>Job title<input required value={editForm.role} onChange={(event) => setEditForm({ ...editForm, role: event.target.value })} /></label>
        {user.role !== "Pod Lead" && <label>Pod<select value={editForm.podId || ""} onChange={(event) => setEditForm({ ...editForm, podId: event.target.value })}><option value="">Unassigned</option>{data.pods.map((pod) => <option key={pod.id} value={pod.id}>{pod.name}</option>)}</select></label>}
        {data.processes.length === 0 && <p className="form-help">No process skills are configured yet. Skills can be added later after the Super Admin creates processes.</p>}
        <fieldset className="process-choice"><legend>Skills</legend>{data.processes.map((process) => <label key={process.id}><input type="checkbox" checked={editForm.skills.includes(process.id)} onChange={() => setEditForm({ ...editForm, skills: editForm.skills.includes(process.id) ? editForm.skills.filter((id) => id !== process.id) : [...editForm.skills, process.id] })} />{process.name}</label>)}</fieldset>
        {user.role !== "Pod Lead" && <fieldset className="process-choice"><legend>Brands</legend>{data.brands.map((brand) => <label key={brand.id}><input type="checkbox" checked={editForm.brandIds.includes(brand.id)} onChange={() => setEditForm({ ...editForm, brandIds: editForm.brandIds.includes(brand.id) ? editForm.brandIds.filter((id) => id !== brand.id) : [...editForm.brandIds, brand.id] })} />{brand.name}</label>)}</fieldset>}
        <label>Status<select value={editForm.status} onChange={(event) => setEditForm({ ...editForm, status: event.target.value })}><option>Active</option><option>On leave</option><option>Inactive</option></select></label>
        <label>Weekly day off<select value={editForm.weeklyOff} onChange={(event) => setEditForm({ ...editForm, weeklyOff: event.target.value })}>{days.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label>
        <label>Preferred days off<select multiple value={editForm.preferredDaysOff.map(String)} onChange={(event) => setEditForm({ ...editForm, preferredDaysOff: [...event.target.selectedOptions].map((option) => Number(option.value)) })}>{days.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label>
        <label>Maximum work days per week<input type="number" min="1" max="7" value={editForm.maxDaysPerWeek} onChange={(event) => setEditForm({ ...editForm, maxDaysPerWeek: event.target.value })} /></label>
      </div>
      {editError && <p className="login-error" role="alert">{editError}</p>}
      <div className="employee-modal-actions"><button type="button" className="button button-secondary" onClick={() => setEditPerson(null)}>Cancel</button><button className="button button-primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button></div>
    </form></div>}
  </>;
}
