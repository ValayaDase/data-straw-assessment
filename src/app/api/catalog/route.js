import { z } from "zod";
import { getAuthorizedUser } from "@/lib/auth";
import connectToDatabase from "@/lib/mongodb";
import { Assignment, AuditLog, Brand, Employee, Pod, Process, WorkingRule } from "@/models";
import { syncPodBrandAssignments } from "@/services/workspace-service";

const requestSchema = z.object({
  type: z.enum(["brand", "process", "pod"]),
  id: z.string().min(1),
  changes: z.record(z.string(), z.unknown()).optional(),
});

export async function PATCH(request) {
  return updateRecord(request, false);
}

export async function DELETE(request) {
  return updateRecord(request, true);
}

async function updateRecord(request, archive) {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before changing catalog records." }, { status: 503 });
  }
  const user = await getAuthorizedUser(["Super Admin"]);
  if (!user) return Response.json({ error: "Only the Super Admin can manage brands, processes, and pods." }, { status: 403 });
  let input;
  try { input = requestSchema.parse(await request.json()); }
  catch { return Response.json({ error: "Choose a valid record and changes." }, { status: 400 }); }

  try {
    await connectToDatabase();
    const { type, id } = input;
    const changes = input.changes || {};
    let Model = type === "brand" ? Brand : type === "process" ? Process : Pod;
    const record = await Model.findOne({ id }).lean();
    if (!record) return Response.json({ error: "That record could not be found." }, { status: 404 });

    if (archive) {
      if (type === "pod") {
        const [employees, brands] = await Promise.all([Employee.countDocuments({ podId: id, status: "Active" }), Brand.countDocuments({ $or: [{ podId: id }, { podIds: id }], active: { $ne: false } })]);
        if (employees || brands) return Response.json({ error: "Move active employees and brands to another pod before removing this pod." }, { status: 409 });
      }
      if (type === "process") {
        if (await Brand.exists({ processes: id, active: { $ne: false } })) return Response.json({ error: "Remove this process from active brands before removing it." }, { status: 409 });
      }
      await Model.updateOne({ id }, { $set: { active: false } });
      if (type === "brand") await Assignment.updateMany({ brandId: id }, { $set: { active: false } });
      if (type === "pod") await Pod.updateOne({ id }, { $set: { lead: "" } });
      await AuditLog.create({ id: `audit-catalog-${Date.now()}`, actorId: user.id, user: user.name, action: `${type} archived`, detail: record.name, createdAt: new Date() });
      return Response.json({ ok: true });
    }

    let allowed = {};
    if (type === "brand") {
      allowed = z.object({ name: z.string().trim().min(2).max(100).optional(), podId: z.string().min(1).optional(), podIds: z.array(z.string().min(1)).min(1).max(20).optional(), calendar: z.enum(["Weekdays", "No Sundays", "365 days", "Custom"]).optional(), processes: z.array(z.string().min(1)).min(1).optional(), coverage: z.number().int().min(1).max(100).optional() }).strict().parse(changes);
      if (allowed.name && await Brand.exists({ name: allowed.name, id: { $ne: id } })) return Response.json({ error: "A brand with this name already exists." }, { status: 409 });
      if (allowed.podIds) {
        const podIds = [...new Set(allowed.podIds)];
        const podCount = await Pod.countDocuments({ id: { $in: podIds }, active: { $ne: false } });
        if (podCount !== podIds.length) return Response.json({ error: "Choose active pods from the list." }, { status: 400 });
        allowed.podIds = podIds;
        allowed.podId = podIds[0];
      }
      if (allowed.podId && !(await Pod.exists({ id: allowed.podId, active: { $ne: false } }))) return Response.json({ error: "Choose an active pod." }, { status: 400 });
      if (allowed.processes) {
        const count = await Process.countDocuments({ id: { $in: allowed.processes }, active: { $ne: false } });
        if (count !== new Set(allowed.processes).size) return Response.json({ error: "Choose active processes from the list." }, { status: 400 });
      }
      if (allowed.name) allowed.initials = allowed.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
    } else if (type === "process") {
      allowed = z.object({ name: z.string().trim().min(2).max(100).optional(), shortName: z.string().trim().min(1).max(8).optional(), color: z.enum(["green", "blue", "violet", "amber", "cyan", "rose", "orange", "pink"]).optional() }).strict().parse(changes);
      if (allowed.name && await Process.exists({ name: allowed.name, id: { $ne: id } })) return Response.json({ error: "A process with this name already exists." }, { status: 409 });
      if (allowed.shortName) allowed.shortName = allowed.shortName.toUpperCase();
    } else {
      allowed = z.object({ name: z.string().trim().min(2).max(100).optional() }).strict().parse(changes);
      if (allowed.name && await Pod.exists({ name: allowed.name, id: { $ne: id } })) return Response.json({ error: "A pod with this name already exists." }, { status: 409 });
    }
    if (!Object.keys(allowed).length) return Response.json({ error: "Enter at least one change." }, { status: 400 });
    await Model.updateOne({ id }, { $set: allowed }, { runValidators: true });
    if (type === "brand" && (allowed.calendar || allowed.coverage)) {
      const days = (allowed.calendar || record.calendar) === "Weekdays" ? [1,2,3,4,5] : (allowed.calendar || record.calendar) === "No Sundays" ? [1,2,3,4,5,6] : [0,1,2,3,4,5,6];
      await WorkingRule.updateOne({ brandId: id }, { $set: { workingDays: days, minimumStaff: allowed.coverage || record.coverage } });
    }
    if (type === "brand") {
      const previousPodIds = record.podIds?.length ? record.podIds : [record.podId];
      const nextPodIds = allowed.podIds || [allowed.podId || record.podId];
      await syncPodBrandAssignments([...new Set([...previousPodIds, ...nextPodIds])]);
    }
    await AuditLog.create({ id: `audit-catalog-${Date.now()}`, actorId: user.id, user: user.name, action: `${type} updated`, detail: record.name, createdAt: new Date() });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) return Response.json({ error: "The changes did not pass validation." }, { status: 400 });
    console.error("Catalog update failed:", error);
    return Response.json({ error: "The catalog change could not be saved." }, { status: 503 });
  }
}
