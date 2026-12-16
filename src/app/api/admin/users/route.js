import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import connectToDatabase from "@/lib/mongodb";
import { getAuthorizedUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { Employee, Pod, User } from "@/models";

export async function GET() {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before managing accounts." }, { status: 503 });
  }
  const admin = await getAuthorizedUser(["Super Admin"]);
  if (!admin) return Response.json({ error: "Only a Super Admin can view user accounts." }, { status: 403 });

  try {
    await connectToDatabase();
    const users = await User.find({}).select("id name email role podId employeeId active createdAt").sort({ name: 1 }).lean();
    return Response.json({ users: users.map(({ _id, __v, ...user }) => user) });
  } catch (error) {
    return Response.json({ error: error.message || "User accounts are temporarily unavailable." }, { status: 503 });
  }
}

export async function POST(request) {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before managing accounts." }, { status: 503 });
  }
  const admin = await getAuthorizedUser(["Super Admin"]);
  if (!admin) return Response.json({ error: "Only a Super Admin can add user accounts." }, { status: 403 });
  if (!(await checkRateLimit(`admin-users:${admin.id}`, 10, 60))) {
    return Response.json({ error: "Too many account changes. Try again shortly." }, { status: 429 });
  }

  let input;
  try {
    input = z.object({
      name: z.string().trim().min(2).max(120),
      email: z.string().email().max(200),
      password: z.string().min(12).max(128),
      role: z.enum(["Super Admin", "Operations Manager", "Pod Lead", "Employee"]),
      podId: z.string().optional(),
      employeeId: z.string().optional(),
    }).parse(await request.json());
  } catch {
    return Response.json({ error: "Enter a valid name, email, password, and role." }, { status: 400 });
  }

  if (input.role === "Employee" && !input.employeeId) {
    return Response.json({ error: "Choose the employee record for this account." }, { status: 400 });
  }
  try {
    await connectToDatabase();
    let employeeRecord;
    if (input.role === "Pod Lead" && !(await Pod.exists({ id: input.podId }))) {
      return Response.json({ error: "Choose an existing pod for this account." }, { status: 400 });
    }
    if (input.role === "Employee") {
      employeeRecord = await Employee.findOne({ id: input.employeeId }).lean();
      if (!employeeRecord) return Response.json({ error: "Choose an existing employee record." }, { status: 400 });
      if (employeeRecord.status !== "Active") return Response.json({ error: "Only active employees can sign in." }, { status: 400 });
      if (employeeRecord.email.toLowerCase() !== input.email.toLowerCase()) {
        return Response.json({ error: "Use the same email address as the selected employee record." }, { status: 400 });
      }
    }
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await User.create({
      id: `user-${randomUUID()}`,
      name: input.name,
      email: input.email.toLowerCase(),
      passwordHash,
      role: input.role,
      podId: employeeRecord?.podId || input.podId || undefined,
      employeeId: input.employeeId || undefined,
    });
    if (input.role === "Pod Lead") {
      await Pod.updateOne({ id: input.podId }, { $set: { lead: input.name } });
    }
    return Response.json({ ok: true, user: { id: user.id, name: user.name, email: user.email, role: user.role, podId: user.podId } });
  } catch (error) {
    if (error.code === 11000) return Response.json({ error: "An account already uses that email." }, { status: 409 });
    return Response.json({ error: "The account could not be created." }, { status: 503 });
  }
}
