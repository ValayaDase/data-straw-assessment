import connectToDatabase from "@/lib/mongodb";

export async function GET() {
  const missing = [];
  if (!process.env.MONGODB_URI) missing.push("MONGODB_URI");
  if (!process.env.AUTH_SECRET) missing.push("AUTH_SECRET");
  if (!process.env.NEXTAUTH_URL) missing.push("NEXTAUTH_URL");

  if (missing.length) {
    return Response.json({ configured: false, error: `Missing required server settings: ${missing.join(", ")}.` }, { status: 503 });
  }

  try {
    await connectToDatabase();
    const assessmentLoginEnabled = Boolean(process.env.ASSESSMENT_ADMIN_EMAIL)
      && Boolean(process.env.ASSESSMENT_ADMIN_PASSWORD);

    return Response.json({
      configured: true,
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
      assessmentLogin: assessmentLoginEnabled ? {
        email: process.env.ASSESSMENT_ADMIN_EMAIL,
        password: process.env.ASSESSMENT_ADMIN_PASSWORD,
      } : null,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ configured: false, error: "MongoDB Atlas is unreachable. Check MONGODB_URI and the Atlas network access list." }, { status: 503 });
  }
}
