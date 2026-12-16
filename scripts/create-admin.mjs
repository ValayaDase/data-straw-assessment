import nextEnv from "@next/env";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

nextEnv.loadEnvConfig(process.cwd());

const userSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  email: { type: String, required: true, lowercase: true, unique: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ["Super Admin", "Operations Manager", "Pod Lead", "Employee"], required: true },
  podId: String,
  employeeId: String,
  active: { type: Boolean, default: true },
}, { timestamps: true });
const User = mongoose.models.User || mongoose.model("User", userSchema);

function askHidden(prompt) {
  if (!stdin.isTTY) throw new Error("Run this command in a terminal so the password can be entered securely.");
  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();

  return new Promise((resolve, reject) => {
    let value = "";
    function onData(buffer) {
      const key = buffer.toString();
      if (key === "\u0003") {
        stdin.setRawMode(false);
        stdin.off("data", onData);
        reject(new Error("Admin setup cancelled."));
      } else if (key === "\r" || key === "\n") {
        stdin.setRawMode(false);
        stdin.off("data", onData);
        stdout.write("\n");
        resolve(value);
      } else if (key === "\u0008" || key === "\u007f") {
        value = value.slice(0, -1);
      } else {
        value += key;
      }
    }
    stdin.on("data", onData);
  });
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI in .env before creating the first admin.");
  if (!process.env.AUTH_SECRET) throw new Error("Set AUTH_SECRET in .env before creating the first admin.");
  if (!process.env.NEXTAUTH_URL) throw new Error("Set NEXTAUTH_URL in .env before creating the first admin.");

  try {
    await mongoose.connect(process.env.MONGODB_URI, { bufferCommands: false, serverSelectionTimeoutMS: 10000 });
  } catch {
    throw new Error("MongoDB Atlas could not be reached. Check MONGODB_URI and your Atlas network access list.");
  }
  if (await User.exists({ role: "Super Admin" })) {
    throw new Error("A Super Admin already exists. Use the in-app user access screen to add another account.");
  }

  const envAdminEmail = process.env.ASSESSMENT_ADMIN_EMAIL?.trim().toLowerCase();
  const envAdminPassword = process.env.ASSESSMENT_ADMIN_PASSWORD;
  const hasEnvAdmin = Boolean(envAdminEmail && envAdminPassword);
  if (Boolean(envAdminEmail) !== Boolean(envAdminPassword)) {
    throw new Error("Set both ASSESSMENT_ADMIN_EMAIL and ASSESSMENT_ADMIN_PASSWORD, or leave both blank to enter them securely in the terminal.");
  }

  let name;
  let email;
  let password;
  if (hasEnvAdmin) {
    name = process.env.ASSESSMENT_ADMIN_NAME?.trim() || "Assessment Super Admin";
    email = envAdminEmail;
    password = envAdminPassword;
  } else {
    const terminal = createInterface({ input: stdin, output: stdout });
    name = (await terminal.question("Admin name: ")).trim();
    email = (await terminal.question("Admin email: ")).trim().toLowerCase();
    terminal.close();
  }

  if (name.length < 2) throw new Error("Enter a name with at least 2 characters.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
  if (await User.exists({ email })) throw new Error("An account already uses that email address.");

  if (!hasEnvAdmin) password = await askHidden("Admin password (at least 12 characters): ");
  const confirmation = hasEnvAdmin ? password : await askHidden("Confirm password: ");
  if (password.length < 12) throw new Error("The password must be at least 12 characters.");
  if (password !== confirmation) throw new Error("The passwords do not match.");

  await User.create({
    id: `user-${randomUUID()}`,
    name,
    email,
    passwordHash: await bcrypt.hash(password, 12),
    role: "Super Admin",
    active: true,
  });

  stdout.write(`Created the Super Admin account for ${email}${hasEnvAdmin ? " using assessment environment credentials" : ""}.\n`);
}

try {
  await main();
} catch (error) {
  console.error(error.message || "Admin setup failed.");
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
