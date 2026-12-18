import { z } from "zod";
import { randomUUID } from "node:crypto";
import { getAuthorizedUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { answerRosterQuestion } from "@/ai/orchestrator";
import { readWorkspace, scopeWorkspaceData } from "@/services/workspace-service";
import connectToDatabase from "@/lib/mongodb";
import { AIConversation, AIMessage } from "@/models";

const inputSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  conversationId: z.preprocess((value) => value === "" ? undefined : value, z.string().uuid().optional()),
});

function configurationResponse() {
  if (!process.env.MONGODB_URI) return Response.json({ error: "Missing required server setting: MONGODB_URI." }, { status: 503 });
  if (!process.env.AUTH_SECRET) return Response.json({ error: "Missing required server setting: AUTH_SECRET." }, { status: 503 });
  if (!process.env.NEXTAUTH_URL) return Response.json({ error: "Missing required server setting: NEXTAUTH_URL." }, { status: 503 });
  return null;
}

export async function GET(request) {
  const configurationError = configurationResponse();
  if (configurationError) return configurationError;

  const user = await getAuthorizedUser(["Super Admin", "Operations Manager", "Pod Lead"]);
  if (!user) return Response.json({ error: "Sign in with an operations role to view assistant history." }, { status: 401 });

  try {
    await connectToDatabase();
    const conversationId = new URL(request.url).searchParams.get("conversationId");
    if (conversationId) {
      const conversation = await AIConversation.findOne({ id: conversationId, userId: user.id }).lean();
      if (!conversation) return Response.json({ error: "Conversation not found." }, { status: 404 });
      const messages = await AIMessage.find({ conversationId, role: { $in: ["user", "assistant"] } }).sort({ createdAt: 1 }).lean();
      return Response.json({ conversationId, messages: messages.map((message) => ({ role: message.role, text: message.content })) });
    }
    const conversations = await AIConversation.find({ userId: user.id }).sort({ updatedAt: -1 }).limit(12).select("id title updatedAt").lean();
    return Response.json({ conversations: conversations.map((item) => ({ id: item.id, title: item.title, updatedAt: item.updatedAt })) });
  } catch (error) {
    return Response.json({ error: error.message || "Assistant history is temporarily unavailable." }, { status: 503 });
  }
}

export async function POST(request) {
  const configurationError = configurationResponse();
  if (configurationError) return configurationError;

  const user = await getAuthorizedUser(["Super Admin", "Operations Manager", "Pod Lead"]);
  if (!user) return Response.json({ error: "Sign in with an operations role to use the assistant." }, { status: 401 });
  if (!process.env.GEMINI_API_KEY) {
    return Response.json({ error: "Gemini is not configured. Add GEMINI_API_KEY to the server environment." }, { status: 503 });
  }
  if (!(await checkRateLimit(`assistant:${user.id}`, 15, 60))) {
    return Response.json({ error: "The assistant is getting a lot of requests. Try again in a minute." }, { status: 429 });
  }

  let input;
  try {
    input = inputSchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Please send a valid question." }, { status: 400 });
  }

  try {
    await connectToDatabase();
    const workspace = scopeWorkspaceData((await readWorkspace()).data, user);
    const conversationId = input.conversationId || randomUUID();
    const existingConversation = input.conversationId
      ? await AIConversation.findOne({ id: input.conversationId, userId: user.id }).lean()
      : null;
    if (input.conversationId && !existingConversation) {
      return Response.json({ error: "Conversation not found." }, { status: 404 });
    }

    const previousMessages = existingConversation
      ? await AIMessage.find({ conversationId, role: { $in: ["user", "assistant"] } }).sort({ createdAt: -1 }).limit(12).lean()
      : [];
    const history = previousMessages.reverse().map((message) => ({ role: message.role, text: message.content }));
    const answer = await answerRosterQuestion(input.message, workspace, history);

    await AIConversation.updateOne(
      { id: conversationId, userId: user.id },
      { $set: { title: existingConversation?.title || input.message.slice(0, 100), updatedAt: new Date() } },
      { upsert: true },
    );
    const messageDate = Date.now();
    await AIMessage.insertMany([
      { id: `message-${messageDate}-${randomUUID()}`, conversationId, role: "user", content: input.message },
      { id: `message-${messageDate}-${randomUUID()}`, conversationId, role: "assistant", content: answer },
    ]);

    return Response.json({ answer, conversationId });
  } catch (error) {
    const message = error.message?.startsWith("AI is not configured") || error.message?.startsWith("MongoDB Atlas")
      ? error.message
      : "The roster assistant could not complete the Gemini request. Check the server logs and try again.";
    return Response.json({ error: message }, { status: 503 });
  }
}
