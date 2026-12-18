import { getAuthorizedUser } from "@/lib/auth";
import connectToDatabase from "@/lib/mongodb";
import { checkRateLimit } from "@/lib/rate-limit";
import { AuditLog, Pod } from "@/models";
import { syncPodBrandAssignments } from "@/services/workspace-service";

export async function POST() {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before syncing pod assignments." }, { status: 503 });
  }
  const user = await getAuthorizedUser(["Operations Manager"]);
  if (!user) return Response.json({ error: "Only the Operations Manager can sync employee pod assignments." }, { status: 403 });
  if (!(await checkRateLimit(`pod-sync:${user.id}`, 10, 60))) {
    return Response.json({ error: "Too many pod sync requests. Try again shortly." }, { status: 429 });
  }

  try {
    await connectToDatabase();
    const pods = await Pod.find({ active: { $ne: false } }).select("id").lean();
    const result = await syncPodBrandAssignments(pods.map((pod) => pod.id));
    if (result.employeesUpdated || result.assignmentsUpdated) {
      await AuditLog.create({
        id: `audit-pod-sync-${Date.now()}`,
        actorId: user.id,
        user: user.name,
        action: "Pod brand assignments synchronized",
        detail: `${result.employeesUpdated} employee(s) · ${result.assignmentsUpdated} assignment(s)`,
        createdAt: new Date(),
      });
    }
    return Response.json({ ok: true, ...result });
  } catch (error) {
    console.error("Pod brand assignment sync failed:", error);
    return Response.json({ error: "Pod-linked brand assignments could not be synchronized." }, { status: 503 });
  }
}
