import mongoose from "mongoose";

const { Schema } = mongoose;

function makeModel(name, fields, indexes = []) {
  if (mongoose.models[name]) return mongoose.models[name];

  const schema = new Schema(fields, { timestamps: true });
  indexes.forEach(([fields, options]) => schema.index(fields, options));
  return mongoose.models[name] || mongoose.model(name, schema);
}

export const User = makeModel("User", {
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  email: { type: String, required: true, lowercase: true, unique: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ["Super Admin", "Operations Manager", "Pod Lead", "Employee"], required: true },
  podId: String,
  employeeId: String,
  active: { type: Boolean, default: true },
});

export const Employee = makeModel("Employee", {
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  email: { type: String, required: true, lowercase: true, unique: true },
  role: { type: String, required: true },
  podId: { type: String, index: true },
  status: { type: String, enum: ["Active", "On leave", "Inactive"], default: "Active" },
  skills: [{ type: String }],
  brandIds: [{ type: String }],
  weeklyOff: { type: Number, min: 0, max: 6, default: 0 },
  preferredDaysOff: [{ type: Number, min: 0, max: 6 }],
  maxDaysPerWeek: { type: Number, min: 1, max: 7, default: 5 },
});

export const Brand = makeModel("Brand", {
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true, unique: true },
  initials: String,
  color: String,
  podId: { type: String, index: true },
  podIds: [{ type: String }],
  calendar: { type: String, required: true },
  processes: [{ type: String }],
  coverage: { type: Number, min: 1, default: 1 },
  active: { type: Boolean, default: true },
});

export const Process = makeModel("Process", {
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true, unique: true },
  shortName: { type: String, required: true },
  color: String,
  active: { type: Boolean, default: true },
});

export const Pod = makeModel("Pod", {
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true, unique: true },
  lead: String,
  leadEmployeeId: String,
  active: { type: Boolean, default: true },
});

export const Assignment = makeModel("Assignment", {
  id: { type: String, required: true, unique: true },
  employeeId: { type: String, required: true, index: true },
  brandId: { type: String, required: true, index: true },
  processIds: [{ type: String }],
  source: { type: String, enum: ["Manual", "Pod"], default: "Manual" },
  active: { type: Boolean, default: true },
}, [[{ employeeId: 1, brandId: 1 }, { unique: true }]]);

export const WorkingRule = makeModel("WorkingRule", {
  id: { type: String, required: true, unique: true },
  brandId: { type: String, required: true, unique: true },
  workingDays: [{ type: Number, min: 0, max: 6 }],
  minimumStaff: { type: Number, min: 1, required: true },
  processRules: [{
    processId: { type: String, required: true },
    workingDays: [{ type: Number, min: 0, max: 6 }],
    minimumStaff: { type: Number, min: 1, max: 100 },
  }],
});

export const Availability = makeModel("Availability", {
  id: { type: String, required: true, unique: true },
  employeeId: { type: String, required: true, index: true },
  date: { type: String, required: true },
  status: { type: String, enum: ["Available", "Unavailable", "Comp-off"], required: true },
  note: String,
}, [[{ employeeId: 1, date: 1 }, { unique: true }]]);

export const Leave = makeModel("Leave", {
  id: { type: String, required: true, unique: true },
  employeeId: { type: String, required: true, index: true },
  startDate: { type: String, required: true },
  endDate: { type: String, required: true },
  status: { type: String, enum: ["Pending", "Approved", "Rejected"], default: "Pending" },
  type: { type: String, required: true },
  decisionBy: String,
  decisionReason: String,
}, [[{ employeeId: 1, startDate: 1, endDate: 1 }, {}]]);

export const PublicHoliday = makeModel("PublicHoliday", {
  id: { type: String, required: true, unique: true },
  date: { type: String, required: true, index: true },
  name: { type: String, required: true },
  region: { type: String, required: true },
});

export const Roster = makeModel("Roster", {
  id: { type: String, required: true, unique: true },
  year: { type: Number, required: true },
  month: { type: Number, min: 0, max: 11, required: true },
  status: { type: String, enum: ["Draft", "Published"], default: "Draft" },
  generatedAt: { type: Date, default: Date.now },
  coverageNeeds: [{ date: String, brandId: String, processId: String, minimumStaff: Number }],
}, [[{ year: 1, month: 1, generatedAt: -1 }, {}]]);

export const RosterEntry = makeModel("RosterEntry", {
  id: { type: String, required: true, unique: true },
  rosterId: { type: String, required: true, index: true },
  date: { type: String, required: true, index: true },
  employeeId: { type: String, required: true, index: true },
  brandId: { type: String, required: true },
  processId: { type: String, required: true },
  source: { type: String, enum: ["Generated", "Manual"], default: "Generated" },
}, [[{ rosterId: 1, date: 1, employeeId: 1 }, {}]]);

export const SchedulingConflict = makeModel("SchedulingConflict", {
  id: { type: String, required: true, unique: true },
  rosterId: { type: String, required: true, index: true },
  date: { type: String, index: true },
  type: { type: String, required: true },
  severity: { type: String, enum: ["Hard Constraint", "Soft Constraint", "Informational", "Hard", "Soft"], default: "Hard Constraint" },
  employeeId: String,
  brandId: String,
  processId: String,
  podId: String,
  relatedEntryIds: [{ type: String }],
  resolutionStatus: { type: String, enum: ["Open", "Resolved", "Informational"], default: "Open" },
  description: String,
  resolutionReason: String,
  resolvedAt: Date,
  detail: String,
  reportedBy: String,
  reportedByName: String,
  resolvedBy: String,
  resolved: { type: Boolean, default: false },
});

export const Notification = makeModel("Notification", {
  id: { type: String, required: true, unique: true },
  userId: { type: String, index: true },
  message: { type: String, required: true },
  type: String,
  read: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
});

export const AuditLog = makeModel("AuditLog", {
  id: { type: String, required: true, unique: true },
  actorId: String,
  user: String,
  action: { type: String, required: true },
  detail: String,
  createdAt: { type: Date, default: Date.now },
});

export const AIConversation = makeModel("AIConversation", {
  id: { type: String, required: true, unique: true },
  userId: { type: String, index: true },
  title: String,
  updatedAt: { type: Date, default: Date.now },
});

export const AIMessage = makeModel("AIMessage", {
  id: { type: String, required: true, unique: true },
  conversationId: { type: String, required: true, index: true },
  role: { type: String, enum: ["user", "assistant", "tool"], required: true },
  content: { type: String, required: true },
  toolName: String,
  createdAt: { type: Date, default: Date.now },
});

export const AutomationJob = makeModel("AutomationJob", {
  id: { type: String, required: true, unique: true },
  type: { type: String, required: true, index: true },
  status: { type: String, enum: ["Queued", "Running", "Complete", "Failed"], default: "Queued", index: true },
  payload: { type: Schema.Types.Mixed, default: {} },
  result: { type: Schema.Types.Mixed },
  error: String,
  startedAt: Date,
  finishedAt: Date,
});
