import { getAuthorizedUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { recalculateRosterConflicts } from "@/services/workspace-service";

export async function POST() {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before checking roster conflicts." }, { status: 503 });
  }
  const user = await getAuthorizedUser(["Super Admin", "Operations Manager"]);
  if (!user) return Response.json({ error: "Sign in with a roster manager account to recalculate checks." }, { status: 403 });
  if (!(await checkRateLimit(`conflict-recalculate:${user.id}`, 20, 60))) {
    return Response.json({ error: "Too many conflict checks. Try again shortly." }, { status: 429 });
  }
  try {
    const validation = await recalculateRosterConflicts();
    return Response.json({ validation });
  } catch (error) {
    return Response.json({ error: error.message || "Roster conflicts could not be recalculated." }, { status: 503 });
  }
}
