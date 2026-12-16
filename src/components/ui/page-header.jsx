export function PageHeader({ eyebrow, title, description, action }) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        <p className="page-description">{description}</p>
      </div>
      {action && <div className="heading-action">{action}</div>}
    </div>
  );
}

export function MetricCard({ label, value, change, note, icon: Icon, tone = "blue" }) {
  return (
    <article className="metric-card">
      <div className={`metric-icon ${tone}`}><Icon size={18} strokeWidth={1.8} /></div>
      <p className="metric-label">{label}</p>
      <div className="metric-value-row"><strong>{value}</strong>{change && <span>{change}</span>}</div>
      <p className="metric-note">{note}</p>
    </article>
  );
}

export function SectionHeading({ title, detail, action }) {
  return (
    <div className="section-heading">
      <div><h2>{title}</h2>{detail && <p>{detail}</p>}</div>
      {action}
    </div>
  );
}

export function StatusBadge({ children, tone = "neutral" }) {
  return <span className={`status-badge ${tone}`}><i />{children}</span>;
}

export function Initials({ name, color = "blue", size = "regular" }) {
  const initials = name.split(" ").slice(0, 2).map((part) => part[0]).join("");
  return <span className={`avatar avatar-${color} ${size === "small" ? "avatar-small" : ""}`}>{initials}</span>;
}

export function EmptyState({ title, detail }) {
  return <div className="empty-state"><strong>{title}</strong><p>{detail}</p></div>;
}
