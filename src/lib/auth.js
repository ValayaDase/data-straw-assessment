import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import connectToDatabase from "@/lib/mongodb";
import { User } from "@/models";

export const authOptions = {
  secret: process.env.AUTH_SECRET,
  session: { strategy: "jwt", maxAge: 60 * 60 * 8 },
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email = credentials?.email?.trim().toLowerCase();
        if (!email || !credentials?.password) return null;
        if (!process.env.MONGODB_URI) throw new Error("Authentication requires MONGODB_URI.");
        if (!process.env.AUTH_SECRET) throw new Error("Authentication requires AUTH_SECRET.");
        if (!process.env.NEXTAUTH_URL) throw new Error("Authentication requires NEXTAUTH_URL.");

        await connectToDatabase();
        const user = await User.findOne({ email, active: true }).lean();
        if (!user || !(await bcrypt.compare(credentials.password, user.passwordHash))) return null;
        return { id: user.id, name: user.name, email: user.email, role: user.role, podId: user.podId, employeeId: user.employeeId };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.userId = user.id;
        token.role = user.role;
        token.podId = user.podId;
        token.employeeId = user.employeeId;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.userId || token.sub;
        session.user.role = token.role || "Employee";
        session.user.podId = token.podId;
        session.user.employeeId = token.employeeId;
      }
      return session;
    },
  },
};

export async function getAuthorizedUser(allowedRoles = []) {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET || !process.env.NEXTAUTH_URL) return null;

  const { getServerSession } = await import("next-auth");
  const session = await getServerSession(authOptions);
  if (!session?.user) return null;
  if (allowedRoles.length && !allowedRoles.includes(session.user.role)) return null;
  return session.user;
}
