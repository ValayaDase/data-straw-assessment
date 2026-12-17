import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import connectToDatabase from "@/lib/mongodb";
import { getAuthorizedUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { AuditLog, Employee, Pod, User } from "@/models";
import { refreshRosterAfterChange } from "@/services/workspace-service";

export async function GET() {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before managing accounts." }, { status: 503 });
  }
  const admin = await getAuthorizedUser(["Super Admin"]);
  if (!admin) return Response.json({ error: "Only a Super Admin can view user accounts." }, { status: 403 });

  try {
    await connectToDatabase();
    const users = await User.find({ role: { $ne: "Employee" } }).select("id name email role podId employeeId active createdAt").sort({ name: 1 }).lean();
    return Response.json({ users: users.map(({ _id, __v, ...user }) => user) });
  } catch (error) {
    return Response.json({ error: error.message || "User accounts are temporarily unavailable." }, { status: 503 });
  }
}

export async function POST(request) {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before managing accounts." }, { status: 503 });
  }
  const actor = await getAuthorizedUser(["Super Admin", "Operations Manager"]);
  if (!actor) return Response.json({ error: "Sign in with an operations role to assign Pod Leads or create manager accounts." }, { status: 403 });
  if (!(await checkRateLimit(`admin-users:${actor.id}`, 10, 60))) {
    return Response.json({ error: "Too many account changes. Try again shortly." }, { status: 429 });
  }

  let input;
  try {
    input = z.object({
      name: z.string().trim().min(2).max(120).optional(),
      email: z.string().email().max(200).optional(),
      password: z.string().min(12).max(128).optional(),
      role: z.enum(["Super Admin", "Operations Manager", "Pod Lead"]),
      podId: z.string().optional(),
      employeeId: z.string().optional(),
    }).superRefine((value, context) => {
      if (value.role === "Pod Lead") {
        if (!value.employeeId) context.addIssue({ code: "custom", message: "Choose an employee for the Pod Lead role." });
      } else {
        if (!value.name || !value.email || !value.password) context.addIssue({ code: "custom", message: "Enter a name, email, and password." });
      }
    }).parse(await request.json());
  } catch {
    return Response.json({ error: "Enter a valid name, email, password, and role." }, { status: 400 });
  }

  if (input.role === "Pod Lead" && actor.role !== "Operations Manager") {
    return Response.json({ error: "Only an Operations Manager can assign a Pod Lead." }, { status: 403 });
  }
  if (input.role !== "Pod Lead" && actor.role !== "Super Admin") {
    return Response.json({ error: "Only a Super Admin can create manager accounts." }, { status: 403 });
  }

  try {
    await connectToDatabase();
    if (input.role === "Pod Lead") {
      const employee = await Employee.findOne({ id: input.employeeId, status: "Active" }).lean();
      if (!employee) return Response.json({ error: "Choose an existing active employee." }, { status: 400 });
      if (!input.podId || employee.podId !== input.podId) {
        return Response.json({ error: "Choose an active employee who belongs to this pod." }, { status: 400 });
      }
      const pod = await Pod.findOne({ id: input.podId, active: { $ne: false } }).lean();
      if (!pod) return Response.json({ error: "Choose an existing active pod." }, { status: 404 });
      const account = await User.findOne({ $or: [{ employeeId: employee.id }, { email: employee.email.toLowerCase() }] });
      if (!account) return Response.json({ error: "This employee has no login yet. Use Create login in Employees first." }, { status: 400 });
      if (!account.active) return Response.json({ error: "This employee’s login is inactive. Reactivate it before assigning the Pod Lead role." }, { status: 400 });
      if (account.role !== "Employee" && !(account.role === "Pod Lead" && account.employeeId === employee.id)) {
        return Response.json({ error: "This employee’s login already has another manager role." }, { status: 409 });
      }

      const previousLeads = await User.find({ role: "Pod Lead", podId: pod.id }).lean();
      for (const previousLead of previousLeads) {
        if (previousLead.employeeId === employee.id) continue;
        await User.updateOne({ id: previousLead.id }, { $set: { role: "Employee" } });
      }
      await Pod.updateMany({ leadEmployeeId: employee.id, id: { $ne: pod.id } }, { $set: { lead: "" }, $unset: { leadEmployeeId: 1 } });
      account.role = "Pod Lead";
      account.employeeId = employee.id;
      account.podId = employee.podId;
      account.name = employee.name;
      account.email = employee.email.toLowerCase();
      await account.save();
      await Pod.updateOne({ id: pod.id }, { $set: { lead: employee.name, leadEmployeeId: employee.id } });
      await AuditLog.create({ id: `audit-${randomUUID()}`, actorId: actor.id, user: actor.name, action: "Pod Lead assigned", detail: `${employee.name} · ${pod.name}`, createdAt: new Date() });
      let warning = "";
      try { await refreshRosterAfterChange({}); }
      catch (error) { warning = "Pod Lead was assigned, but the roster could not refresh. Review the roster before publishing."; console.error("Roster refresh after Pod Lead assignment failed:", error); }
      return Response.json({ ok: true, ...(warning ? { warning } : {}), user: { id: account.id, name: account.name, email: account.email, role: account.role, podId: account.podId, employeeId: account.employeeId } });
    }
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await User.create({
      id: `user-${randomUUID()}`,
      name: input.name,
      email: input.email.toLowerCase(),
      passwordHash,
      role: input.role,
    });
    await AuditLog.create({ id: `audit-${randomUUID()}`, actorId: actor.id, user: actor.name, action: `${input.role} account created`, detail: `${user.name} · ${user.email}`, createdAt: new Date() });
    return Response.json({ ok: true, user: { id: user.id, name: user.name, email: user.email, role: user.role, podId: user.podId } });
  } catch (error) {
    console.error("Manager account operation failed:", error);
    if (error.code === 11000) return Response.json({ error: "An account already uses that email." }, { status: 409 });
    return Response.json({ error: "The account could not be created." }, { status: 503 });
  }
}
