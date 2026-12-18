import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import connectToDatabase from "@/lib/mongodb";
import { getAuthorizedUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { Assignment, AuditLog, Brand, Employee, Pod, Process, User } from "@/models";
import { refreshRosterAfterChange, syncPodBrandAssignments } from "@/services/workspace-service";

const employeeInput = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  jobTitle: z.string().trim().min(2).max(100),
  podName: z.string().trim().max(100).optional().default(""),
  skills: z.array(z.string().trim().min(1)).max(30).default([]),
  brands: z.array(z.string().trim().min(1)).max(30).default([]),
  weeklyOff: z.number().int().min(0).max(6).default(0),
  preferredDaysOff: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  maxDaysPerWeek: z.number().int().min(1).max(7).default(5),
});

function makeTemporaryPassword(name) {
  const username = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "") || "employee";
  return `${username}@company${new Date().getFullYear()}`;
}

async function createEmployeeWithAccount(input, admin) {
  const email = input.email.toLowerCase();
  if (await Employee.exists({ email })) throw new Error("An employee already uses this email.");
  if (await User.exists({ email })) throw new Error("A login account already uses this email.");

  const pod = input.podName
    ? await Pod.findOne({ name: { $regex: `^${input.podName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" }, active: { $ne: false } }).lean()
    : null;
  if (input.podName && !pod) throw new Error(`Pod “${input.podName}” does not exist.`);
  if (admin.role === "Pod Lead" && (!pod || pod.id !== admin.podId)) throw new Error("You can only add employees to your own pod.");
  if (admin.role === "Pod Lead" && input.brands.length) throw new Error("Only an Operations Manager can assign brands to an employee.");

  const processes = input.skills.length ? await Process.find({ active: { $ne: false }, $or: input.skills.flatMap((skill) => [
      { id: skill },
      { name: { $regex: `^${skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } },
      { shortName: { $regex: `^${skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } },
  ]) }).lean() : [];
  const matchedSkills = input.skills.map((skill) => processes.find((item) => item.id === skill || item.name.toLowerCase() === skill.toLowerCase() || item.shortName.toLowerCase() === skill.toLowerCase()));
  if (matchedSkills.some((item) => !item)) {
    throw new Error("One or more skills do not match an existing process.");
  }
  const skillIds = [...new Set(matchedSkills.map((item) => item.id))];

  const brands = input.brands.length
    ? await Brand.find({ active: { $ne: false }, $or: input.brands.flatMap((brand) => [{ id: brand }, { name: { $regex: `^${brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } }]) }).lean()
    : [];
  const brandIds = [...new Set(brands.map((brand) => brand.id))];
  const missingBrand = input.brands.find((value) => !brands.some((brand) => brand.id === value || brand.name.toLowerCase() === value.toLowerCase()));
  if (missingBrand) throw new Error(`Brand “${missingBrand}” does not exist.`);
  for (const brand of brands) {
    if (!skillIds.length) throw new Error(`Choose at least one skill before assigning ${input.name} to ${brand.name}.`);
    if (!brand.processes.some((id) => skillIds.includes(id))) throw new Error(`Employee skills do not match any process required by ${brand.name}.`);
  }

  const employeeId = `emp-${randomUUID()}`;
  const temporaryPassword = makeTemporaryPassword(input.name);
  const passwordHash = await bcrypt.hash(temporaryPassword, 12);
  await Employee.create({
    id: employeeId,
    name: input.name,
    email,
    role: input.jobTitle,
    ...(pod ? { podId: pod.id } : {}),
    status: "Active",
    skills: skillIds,
    brandIds,
    weeklyOff: input.weeklyOff,
    preferredDaysOff: [...new Set(input.preferredDaysOff)],
    maxDaysPerWeek: input.maxDaysPerWeek,
  });

  try {
    for (const brand of brands) {
      const processIds = brand.processes.filter((id) => skillIds.includes(id));
      await Assignment.create({ id: `assignment-${randomUUID()}`, employeeId, brandId: brand.id, processIds, active: true });
    }
    if (pod) await syncPodBrandAssignments([pod.id], [employeeId]);
    const user = await User.create({
      id: `user-${randomUUID()}`,
      name: input.name,
      email,
      passwordHash,
      role: "Employee",
      ...(pod ? { podId: pod.id } : {}),
      employeeId,
    });
    try { await AuditLog.create({ id: `audit-${randomUUID()}`, actorId: admin.id, user: admin.name, action: "Employee and login created", detail: input.name }); }
    catch (error) { console.error("Employee account audit entry could not be saved:", error); }
    return { id: employeeId, name: input.name, email, temporaryPassword, userId: user.id, brandIds };
  } catch (error) {
    await Assignment.deleteMany({ employeeId });
    await Employee.deleteOne({ id: employeeId });
    if (error.code === 11000) throw new Error("A login account already uses this email.");
    throw error;
  }
}

async function createAccountForEmployee(employeeId, admin) {
  const employee = await Employee.findOne({ id: employeeId }).lean();
  if (!employee) throw new Error("Employee record no longer exists.");
  if (employee.status !== "Active") throw new Error("Only active employees can receive a login.");
  if (admin.role === "Pod Lead" && employee.podId !== admin.podId) throw new Error("You can only create logins for employees in your pod.");
  if (await User.exists({ $or: [{ employeeId }, { email: employee.email }] })) throw new Error("This employee already has a login account.");
  const temporaryPassword = makeTemporaryPassword(employee.name);
  const user = await User.create({
    id: `user-${randomUUID()}`,
    name: employee.name,
    email: employee.email.toLowerCase(),
    passwordHash: await bcrypt.hash(temporaryPassword, 12),
    role: "Employee",
    podId: employee.podId,
    employeeId: employee.id,
  });
  try { await AuditLog.create({ id: `audit-${randomUUID()}`, actorId: admin.id, user: admin.name, action: "Employee login created", detail: employee.name }); }
  catch (error) { console.error("Employee account audit entry could not be saved:", error); }
  return { id: employee.id, name: employee.name, email: employee.email, temporaryPassword, userId: user.id };
}

export async function GET() {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before managing employees." }, { status: 503 });
  }
  const admin = await getAuthorizedUser(["Super Admin", "Operations Manager", "Pod Lead"]);
  if (!admin) return Response.json({ error: "Only workspace managers can view employee account status." }, { status: 403 });
  try {
    await connectToDatabase();
    const employeeFilter = admin.role === "Pod Lead" ? { podId: admin.podId } : {};
    const [employees, accounts] = await Promise.all([
      Employee.find(employeeFilter).select("id email").lean(),
      User.find({ role: { $in: ["Employee", "Pod Lead"] }, ...(admin.role === "Pod Lead" ? { podId: admin.podId } : {}) }).select("employeeId email").lean(),
    ]);
    const linkedEmployeeIds = new Set(accounts.map((item) => item.employeeId).filter(Boolean));
    const linkedEmails = new Set(accounts.map((item) => item.email.toLowerCase()));
    return Response.json({ linkedEmployeeIds: employees.filter((item) => linkedEmployeeIds.has(item.id) || linkedEmails.has(item.email.toLowerCase())).map((item) => item.id) });
  } catch (error) {
    return Response.json({ error: error.message || "Employee account status is unavailable." }, { status: 503 });
  }
}

export async function POST(request) {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before managing employees." }, { status: 503 });
  }
  const admin = await getAuthorizedUser(["Super Admin", "Operations Manager", "Pod Lead"]);
  if (!admin) return Response.json({ error: "Only workspace managers can add employees." }, { status: 403 });
  if (!(await checkRateLimit(`admin-employees:${admin.id}`, 60, 60))) {
    return Response.json({ error: "Too many employee changes. Try again shortly." }, { status: 429 });
  }

  let body;
  try {
    body = z.object({
      employees: z.array(employeeInput).min(1).max(300).optional(),
      employeeIds: z.array(z.string().min(1)).min(1).max(300).optional(),
    }).refine((value) => Boolean(value.employees) !== Boolean(value.employeeIds)).parse(await request.json());
  } catch {
    return Response.json({ error: "Check the employee fields and try again." }, { status: 400 });
  }

  try {
    await connectToDatabase();
    const pod = admin.role === "Pod Lead" ? await Pod.findOne({ id: admin.podId }).lean() : null;
    if (admin.role === "Pod Lead" && !pod) return Response.json({ error: "Your Pod Lead account is not linked to a pod." }, { status: 403 });
    const created = [];
    const errors = [];
    if (body.employeeIds) {
      for (const [index, employeeId] of body.employeeIds.entries()) {
        try {
          created.push(await createAccountForEmployee(employeeId, admin));
        } catch (error) {
          errors.push({ row: index + 1, name: employeeId, error: error.message || "Employee login could not be created." });
        }
      }
    } else {
      for (const [index, input] of body.employees.entries()) {
        try {
          created.push(await createEmployeeWithAccount(admin.role === "Pod Lead" ? { ...input, podName: pod.name } : input, admin));
        } catch (error) {
          errors.push({ row: index + 1, name: input.name, error: error.message || "Employee could not be added." });
        }
      }
    }
    let warning = "";
    const affectedBrands = [...new Set(created.flatMap((person) => person.brandIds || []))];
    if (affectedBrands.length) {
      try {
        await refreshRosterAfterChange({ brandIds: affectedBrands });
      } catch (error) {
        console.error("Employee accounts were saved, but roster refresh failed:", error);
        warning = "Employees and accounts were saved, but automatic roster update failed. Check roster coverage.";
      }
    }
    return Response.json({ ok: true, created, errors, warning });
  } catch (error) {
    return Response.json({ error: error.message || "Employees could not be saved." }, { status: 503 });
  }
}

const employeeChanges = z.object({
  email: z.string().trim().email().max(200).optional(),
  role: z.string().trim().min(2).max(100).optional(),
  podId: z.string().optional(),
  skills: z.array(z.string()).max(30).optional(),
  brandIds: z.array(z.string()).max(30).optional(),
  status: z.enum(["Active", "On leave", "Inactive"]).optional(),
  weeklyOff: z.number().int().min(0).max(6).optional(),
  preferredDaysOff: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  maxDaysPerWeek: z.number().int().min(1).max(7).optional(),
}).refine((changes) => Object.keys(changes).length > 0);

export async function PATCH(request) {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before managing employees." }, { status: 503 });
  }
  const admin = await getAuthorizedUser(["Super Admin", "Operations Manager", "Pod Lead"]);
  if (!admin) return Response.json({ error: "Only workspace managers can edit employees." }, { status: 403 });
  if (!(await checkRateLimit(`admin-employees:${admin.id}`, 60, 60))) {
    return Response.json({ error: "Too many employee changes. Try again shortly." }, { status: 429 });
  }

  let input;
  try {
    input = z.object({ id: z.string().min(1), changes: employeeChanges }).parse(await request.json());
  } catch {
    return Response.json({ error: "Check the employee changes and try again." }, { status: 400 });
  }

  try {
    await connectToDatabase();
    const employee = await Employee.findOne({ id: input.id }).lean();
    if (!employee) return Response.json({ error: "Employee record not found." }, { status: 404 });
    const changes = input.changes;
    const podChanged = Object.hasOwn(changes, "podId");
    if (admin.role === "Pod Lead" && employee.podId !== admin.podId) return Response.json({ error: "You can only edit employees in your pod." }, { status: 403 });
    if (admin.role === "Pod Lead" && (changes.podId || changes.brandIds || changes.email || changes.status)) {
      return Response.json({ error: "Pod Leads cannot change employee pods, brands, login email, or employment status." }, { status: 403 });
    }

    if (changes.podId) {
      const targetPod = await Pod.findOne({ id: changes.podId, active: { $ne: false } }).lean();
      if (!targetPod) return Response.json({ error: "Choose an active pod." }, { status: 400 });
      const linkedBrands = await Brand.find({ active: { $ne: false }, $or: [{ podId: targetPod.id }, { podIds: targetPod.id }] }).select("processes").lean();
      const targetSkills = changes.skills || employee.skills || [];
      const requiredProcesses = [...new Set(linkedBrands.flatMap((brand) => brand.processes || []))];
      if (requiredProcesses.length && !requiredProcesses.some((processId) => targetSkills.includes(processId))) {
        return Response.json({ error: "This employee has no skill required by a brand linked to this pod. Add a matching skill or assign them to a compatible pod." }, { status: 400 });
      }
    }
    if (changes.skills) {
      const count = await Process.countDocuments({ id: { $in: changes.skills }, active: { $ne: false } });
      if (count !== new Set(changes.skills).size) return Response.json({ error: "Choose existing processes for employee skills." }, { status: 400 });
    }
    const currentBrandIds = changes.brandIds || employee.brandIds || [];
    let currentBrands = [];
    if (changes.brandIds || changes.skills) {
      currentBrands = await Brand.find({ id: { $in: currentBrandIds } }).lean();
      if (currentBrands.length !== new Set(currentBrandIds).size) return Response.json({ error: "Choose existing brands." }, { status: 400 });
      const currentSkills = changes.skills || employee.skills;
      if (currentBrands.some((brand) => !brand.processes.some((id) => currentSkills.includes(id)))) {
        return Response.json({ error: "Choose skills that match each selected brand’s processes." }, { status: 400 });
      }
    }
    try { await AuditLog.create({ id: `audit-${randomUUID()}`, actorId: admin.id, user: admin.name, action: "Employee details updated", detail: employee.name }); }
    catch (error) { console.error("Employee update audit entry could not be saved:", error); }
    if (changes.email) {
      changes.email = changes.email.toLowerCase();
      if (await Employee.exists({ email: changes.email, id: { $ne: employee.id } })) return Response.json({ error: "Another employee already uses this email." }, { status: 409 });
      if (await User.exists({ email: changes.email, employeeId: { $ne: employee.id } })) return Response.json({ error: "Another login account already uses this email." }, { status: 409 });
    }

    const unsetFields = {};
    if (changes.podId === "") {
      delete changes.podId;
      unsetFields.podId = 1;
    }
    await Employee.updateOne({ id: employee.id }, { $set: changes, ...(Object.keys(unsetFields).length ? { $unset: unsetFields } : {}) }, { runValidators: true });
    const accountChanges = {};
    if (changes.email) accountChanges.email = changes.email;
    if (changes.podId) accountChanges.podId = changes.podId;
    if (Object.keys(accountChanges).length) await User.updateOne({ employeeId: employee.id, role: "Employee" }, { $set: accountChanges });
    if (Object.keys(unsetFields).length) await User.updateOne({ employeeId: employee.id, role: "Employee" }, { $unset: unsetFields });
    if (changes.brandIds || changes.skills) {
      if (changes.brandIds) await Assignment.deleteMany({ employeeId: employee.id, brandId: { $nin: changes.brandIds } });
      const currentSkills = changes.skills || employee.skills;
      for (const brand of currentBrands) {
        const existing = await Assignment.findOne({ employeeId: employee.id, brandId: brand.id }).lean();
        const processIds = brand.processes.filter((id) => currentSkills.includes(id));
        await Assignment.updateOne(
          { employeeId: employee.id, brandId: brand.id },
          { $set: { processIds, active: true }, $setOnInsert: { id: `assignment-${randomUUID()}` } },
          { upsert: true },
        );
      }
    }
    if (podChanged || changes.skills) {
      await syncPodBrandAssignments([...new Set([employee.podId, changes.podId].filter(Boolean))], [employee.id]);
    }
    let warning = "";
    if (changes.brandIds || changes.skills || changes.weeklyOff || changes.status || podChanged) {
      try {
        let affectedBrandIds = [...new Set([...(employee.brandIds || []), ...currentBrandIds])];
        if (podChanged) {
          const podIds = [...new Set([employee.podId, changes.podId].filter(Boolean))];
          const podBrands = await Brand.find({ $or: [{ podId: { $in: podIds } }, { podIds: { $in: podIds } }] }).select("id").lean();
          affectedBrandIds = [...new Set([...affectedBrandIds, ...podBrands.map((brand) => brand.id)])];
        }
        await refreshRosterAfterChange({ brandIds: affectedBrandIds });
      } catch (error) {
        console.error("Employee changes were saved, but roster refresh failed:", error);
        warning = "Employee changes were saved, but automatic roster update failed. Check roster coverage.";
      }
    }
    return Response.json({ ok: true, warning });
  } catch (error) {
    if (error.code === 11000) return Response.json({ error: "Another employee or account already uses this email." }, { status: 409 });
    return Response.json({ error: error.message || "Employee changes could not be saved." }, { status: 503 });
  }
}

export async function DELETE(request) {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before managing employees." }, { status: 503 });
  }
  const admin = await getAuthorizedUser(["Super Admin", "Operations Manager", "Pod Lead"]);
  if (!admin) return Response.json({ error: "Only workspace managers can remove employees." }, { status: 403 });
  if (!(await checkRateLimit(`admin-employees:${admin.id}`, 60, 60))) {
    return Response.json({ error: "Too many employee changes. Try again shortly." }, { status: 429 });
  }

  const employeeId = new URL(request.url).searchParams.get("id");
  if (!employeeId) return Response.json({ error: "Choose an employee to remove." }, { status: 400 });
  try {
    await connectToDatabase();
    const employee = await Employee.findOne({ id: employeeId }).lean();
    if (!employee) return Response.json({ error: "Employee record not found." }, { status: 404 });
    if (admin.role === "Pod Lead" && employee.podId !== admin.podId) return Response.json({ error: "You can only remove employees from your pod." }, { status: 403 });
    const employeeAccount = await User.findOne({ employeeId: employee.id }).select("role").lean();
    if (admin.role === "Pod Lead" && (employee.id === admin.employeeId || employeeAccount?.role !== "Employee")) {
      return Response.json({ error: "Pod Leads can only remove regular employees from their pod." }, { status: 403 });
    }
    if (admin.role !== "Super Admin" && employeeAccount && employeeAccount.role !== "Employee") {
      return Response.json({ error: "Only the Super Admin can remove a team member with a manager role." }, { status: 403 });
    }

    const brandIds = employee.brandIds || [];
    await Employee.updateOne({ id: employee.id }, { $set: { status: "Inactive", brandIds: [] }, $unset: { podId: 1 } });
    await Assignment.updateMany({ employeeId: employee.id }, { $set: { active: false } });
    await User.updateOne({ employeeId: employee.id }, { $set: { active: false }, $unset: { podId: 1 } });
    if (employeeAccount?.role === "Pod Lead") await Pod.updateOne({ id: employee.podId, lead: employee.name }, { $set: { lead: "" } });
    try { await AuditLog.create({ id: `audit-${randomUUID()}`, actorId: admin.id, user: admin.name, action: "Employee removed from pod", detail: employee.name }); }
    catch (error) { console.error("Employee removal audit entry could not be saved:", error); }

    let warning = "";
    if (brandIds.length) {
      try { await refreshRosterAfterChange({ brandIds }); }
      catch (error) {
        console.error("Employee was removed, but roster refresh failed:", error);
        warning = "Employee was removed, but the automatic roster update failed. Check roster coverage.";
      }
    }
    return Response.json({ ok: true, warning });
  } catch (error) {
    console.error("Employee removal failed:", error);
    return Response.json({ error: error.message || "Employee could not be removed." }, { status: 503 });
  }
}
