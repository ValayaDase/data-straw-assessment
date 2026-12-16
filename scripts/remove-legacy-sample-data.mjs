import nextEnv from "@next/env";
import mongoose from "mongoose";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

nextEnv.loadEnvConfig(process.cwd());

const sampleBrands = [
  ["luma", "Luma Home"], ["nori", "Nori Kitchen"], ["velora", "Velora Skin"],
  ["morrow", "Morrow Goods"], ["solace", "Solace Living"], ["kinfield", "Kinfield Co."],
  ["everly", "Everly Active"], ["sunday", "Sunday Studio"],
];
const sampleProcesses = [
  ["cs", "Customer Support", "CS"], ["acc", "Abandoned Cart", "ACC"],
  ["ndr", "Delivery Reports", "NDR"], ["ret", "Retention", "RET"],
];
const samplePods = [
  ["pod-north", "North Pod"], ["pod-south", "South Pod"], ["pod-east", "East Pod"],
  ["pod-west", "West Pod"], ["pod-central", "Central Pod"],
];

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI before removing legacy sample records.");
  try {
    await mongoose.connect(process.env.MONGODB_URI, { bufferCommands: false, serverSelectionTimeoutMS: 10000 });
  } catch {
    throw new Error("MongoDB Atlas could not be reached. Check MONGODB_URI and your Atlas network access list.");
  }

  const models = await import("../src/models/index.js");
  const { AIConversation, AIMessage, Assignment, AuditLog, Availability, Brand, Employee, Leave, Notification, Pod, Process, PublicHoliday, Roster, RosterEntry, SchedulingConflict, User, WorkingRule } = models;

  const employees = await Employee.find({ email: /@datastraw\.demo$/i }).select("id").lean();
  const employeeIds = employees.map((employee) => employee.id);
  const brands = await Brand.find({ $or: sampleBrands.map(([id, name]) => ({ id, name })) }).select("id").lean();
  const brandIds = brands.map((brand) => brand.id);
  const processes = await Process.find({ $or: sampleProcesses.map(([id, name, shortName]) => ({ id, name, shortName })) }).select("id").lean();
  const processIds = processes.map((process) => process.id);
  const pods = await Pod.find({ $or: samplePods.map(([id, name]) => ({ id, name })) }).select("id").lean();
  const podIds = pods.map((pod) => pod.id);
  const legacyConversations = await AIConversation.find({ userId: { $in: ["demo-manager", "environment-admin"] } }).select("id").lean();

  const recordCounts = {
    sampleEmployees: employees.length,
    sampleBrands: brands.length,
    sampleProcesses: processes.length,
    samplePods: pods.length,
    legacyAssistantConversations: legacyConversations.length,
    relatedAssignments: employeeIds.length || brandIds.length ? await Assignment.countDocuments({ $or: [{ employeeId: { $in: employeeIds } }, { brandId: { $in: brandIds } }] }) : 0,
    relatedLeaveRequests: employeeIds.length ? await Leave.countDocuments({ employeeId: { $in: employeeIds } }) : 0,
    relatedAvailability: employeeIds.length ? await Availability.countDocuments({ employeeId: { $in: employeeIds } }) : 0,
    relatedRosterEntries: employeeIds.length || brandIds.length ? await RosterEntry.countDocuments({ $or: [{ employeeId: { $in: employeeIds } }, { brandId: { $in: brandIds } }] }) : 0,
    sampleRoster: await Roster.countDocuments({ id: "roster-dec-2026" }),
    relatedUserAccounts: await User.countDocuments({ $or: [...(employeeIds.length ? [{ employeeId: { $in: employeeIds } }] : []), { email: /@datastraw\.demo$/i }] }),
    legacyAuditRows: await AuditLog.countDocuments({ $or: [{ id: { $in: ["log-1", "log-2", "log-3"] } }, { actorId: "demo-manager" }] }),
    legacyNotifications: await Notification.countDocuments({ id: { $in: ["notification-leave-1", "notification-leave-2", "notification-leave-3", "notification-leave-4"] } }),
  };

  stdout.write("Legacy sample records found (counts only):\n");
  stdout.write(`${JSON.stringify(recordCounts, null, 2)}\n`);
  if (Object.values(recordCounts).every((count) => count === 0)) {
    stdout.write("No legacy sample records matched. Nothing was deleted.\n");
    return;
  }

  if (!stdin.isTTY) throw new Error("Run this cleanup command in a terminal. It requires explicit interactive confirmation.");
  const terminal = createInterface({ input: stdin, output: stdout });
  const confirmation = await terminal.question('To remove only these legacy records, type "REMOVE LEGACY SAMPLE DATA": ');
  terminal.close();
  if (confirmation !== "REMOVE LEGACY SAMPLE DATA") {
    stdout.write("Cancelled. No records were deleted.\n");
    return;
  }

  const employeeFilter = employeeIds.length ? { employeeId: { $in: employeeIds } } : null;
  const brandFilter = brandIds.length ? { brandId: { $in: brandIds } } : null;
  const relatedFilter = { $or: [employeeFilter, brandFilter].filter(Boolean) };
  const rosterEntries = await RosterEntry.find(relatedFilter).select("rosterId").lean();
  const affectedRosterIds = [...new Set(rosterEntries.map((entry) => entry.rosterId))];
  const fullSampleRosterIds = ["roster-dec-2026"];

  await Promise.all([
    employeeIds.length ? Assignment.deleteMany(employeeFilter) : null,
    brandIds.length ? Assignment.deleteMany(brandFilter) : null,
    employeeIds.length ? Leave.deleteMany(employeeFilter) : null,
    employeeIds.length ? Availability.deleteMany(employeeFilter) : null,
    employeeIds.length ? User.deleteMany({ $or: [{ employeeId: { $in: employeeIds } }, { email: /@datastraw\.demo$/i }] }) : User.deleteMany({ email: /@datastraw\.demo$/i }),
    brandIds.length ? WorkingRule.deleteMany({ brandId: { $in: brandIds } }) : null,
    employeeIds.length || brandIds.length ? RosterEntry.deleteMany(relatedFilter) : null,
    employeeIds.length || brandIds.length || affectedRosterIds.length
      ? SchedulingConflict.deleteMany({ $or: [...(employeeIds.length ? [{ employeeId: { $in: employeeIds } }] : []), ...(brandIds.length ? [{ brandId: { $in: brandIds } }] : []), ...(affectedRosterIds.length ? [{ rosterId: { $in: affectedRosterIds } }] : []), { rosterId: { $in: fullSampleRosterIds } }] })
      : SchedulingConflict.deleteMany({ rosterId: { $in: fullSampleRosterIds } }),
    Roster.updateMany({ "coverageNeeds.brandId": { $in: brandIds } }, { $pull: { coverageNeeds: { brandId: { $in: brandIds } } } }),
    Roster.deleteMany({ id: { $in: fullSampleRosterIds } }),
    Brand.deleteMany({ $or: sampleBrands.map(([id, name]) => ({ id, name })) }),
    PublicHoliday.deleteMany({ id: "holiday-1", name: "Christmas Day", region: "All teams" }),
    AuditLog.deleteMany({ $or: [{ id: { $in: ["log-1", "log-2", "log-3"] } }, { actorId: "demo-manager" }] }),
    AIConversation.deleteMany({ userId: { $in: ["demo-manager", "environment-admin"] } }),
    legacyConversations.length ? AIMessage.deleteMany({ conversationId: { $in: legacyConversations.map((item) => item.id) } }) : null,
    Notification.deleteMany({ id: { $in: ["notification-leave-1", "notification-leave-2", "notification-leave-3", "notification-leave-4"] } }),
    Employee.deleteMany({ email: /@datastraw\.demo$/i }),
  ].filter(Boolean));

  for (const processId of processIds) {
    const references = await Promise.all([
      Brand.countDocuments({ processes: processId }),
      Employee.countDocuments({ skills: processId }),
      Assignment.countDocuments({ processIds: processId }),
    ]);
    if (references.every((count) => count === 0)) await Process.deleteOne({ id: processId });
  }

  for (const podId of podIds) {
    const references = await Promise.all([
      Brand.countDocuments({ podId }),
      Employee.countDocuments({ podId }),
      User.countDocuments({ podId }),
    ]);
    if (references.every((count) => count === 0)) await Pod.deleteOne({ id: podId });
  }

  stdout.write("Removed the legacy sample records that matched the preview. Other workspace records were kept.\n");
}

try {
  await main();
} catch (error) {
  console.error(error.message || "Legacy sample cleanup failed.");
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
