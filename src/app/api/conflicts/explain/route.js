import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import { getAuthorizedUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { readWorkspace, scopeWorkspaceData } from "@/services/workspace-service";
import { findReplacementResources, validateRoster } from "@/scheduler";

const inputSchema = z.object({ conflictId: z.string().min(1).max(2000) });

export async function POST(request) {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) {
    return Response.json({ error: "Set MONGODB_URI, AUTH_SECRET, and NEXTAUTH_URL before requesting an AI explanation." }, { status: 503 });
  }
  if (!process.env.GEMINI_API_KEY) return Response.json({ error: "Gemini is not configured. Add GEMINI_API_KEY to the server environment." }, { status: 503 });
  const user = await getAuthorizedUser(["Super Admin", "Operations Manager", "Pod Lead"]);
  if (!user) return Response.json({ error: "Sign in with an operations role to request an explanation." }, { status: 401 });
  if (!(await checkRateLimit(`conflict-explain:${user.id}`, 12, 60))) return Response.json({ error: "Too many explanation requests. Try again shortly." }, { status: 429 });

  let input;
  try { input = inputSchema.parse(await request.json()); }
  catch { return Response.json({ error: "Choose a valid conflict." }, { status: 400 }); }

  try {
    const workspace = scopeWorkspaceData((await readWorkspace()).data, user);
    const validation = validateRoster(workspace.roster, workspace);
    const conflict = validation.conflicts.find((item) => item.id === input.conflictId)
      || workspace.schedulingConflicts.find((item) => item.id === input.conflictId);
    if (!conflict) return Response.json({ error: "That conflict is no longer available in your workspace." }, { status: 404 });

    const suggestions = conflict.severity === "Hard Constraint"
      ? findReplacementResources(workspace, { date: conflict.date, employeeId: conflict.employeeId, brandId: conflict.brandId, processId: conflict.processId }).map((employee) => ({ id: employee.id, name: employee.name }))
      : [];
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const result = await ai.interactions.create({
      model: process.env.GEMINI_MODEL || "gemini-3.8-flash",
      system_instruction: "Explain the provided roster conflict in plain language. You may recommend only the eligible people included in the supplied candidate list. Never claim that a conflict is resolved, never invent candidates, and never propose ignoring leave, weekly offs, eligibility, availability, or workload rules. This is read-only advice: you cannot edit or publish rosters. Keep the answer concise.",
      input: JSON.stringify({ conflict: { type: conflict.type, severity: conflict.severity, date: conflict.date, description: conflict.description || conflict.detail, employeeId: conflict.employeeId, brandId: conflict.brandId, processId: conflict.processId }, eligibleCandidates: suggestions }),
    });
    if (!result.output_text) throw new Error("Gemini returned an empty explanation.");
    return Response.json({ explanation: result.output_text, suggestions });
  } catch (error) {
    console.error("Conflict explanation failed:", error);
    return Response.json({ error: "Gemini could not explain this conflict. Check the server logs and try again." }, { status: 503 });
  }
}
