// Creates the first Super Admin. Usage: npm run create-admin -- "Full Name" email@example.com
import { z } from "zod";
import { temporaryPassword } from "../src/lib/password";
import { addSuperAdmin, connect, hasSuperAdmin } from "./setup";

const [, , fullName, rawEmail] = process.argv;
const email = z.email().safeParse(rawEmail?.toLowerCase());
const { DATABASE_URL } = process.env;
if (!fullName?.trim() || !email.success) {
  console.error('Usage: npm run create-admin -- "Full Name" email@example.com');
  process.exit(1);
}
if (!DATABASE_URL) {
  console.error("Set DATABASE_URL first. See .env.example.");
  process.exit(1);
}

const sql = connect(DATABASE_URL);
try {
  if (await hasSuperAdmin(sql))
    throw new Error("A Super Admin already exists. Add more users in the app.");
  const password = temporaryPassword();
  await addSuperAdmin(sql, { fullName: fullName.trim(), email: email.data, password });
  console.log(`Super Admin created.\nEmail: ${email.data}\nTemporary password: ${password}`);
  console.log("Sign in and choose a new password. This one is not shown again.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
