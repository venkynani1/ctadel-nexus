// Creates the first Super Admin. Usage: npm run create-admin -- "Full Name" email@example.com
import postgres from "postgres";
import { z } from "zod";
import { databaseUrl } from "../src/lib/database-url";
import { temporaryPassword } from "../src/lib/password";
import { hashPassword } from "../src/lib/password-hash";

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

const sql = postgres(databaseUrl(DATABASE_URL), { max: 1, prepare: false });
try {
  const [existing] = await sql`
    select 1 from nexus.profiles where role_key = 'super_admin' and is_active`;
  if (existing) throw new Error("A Super Admin already exists. Add more users in the app.");
  const password = temporaryPassword();
  const hash = await hashPassword(password);
  await sql.begin(async (tx) => {
    const [{ id }] = await tx`insert into nexus.profiles (email, full_name, role_key)
      values (${email.data}, ${fullName.trim()}, 'super_admin') returning id`;
    await tx`insert into nexus.passwords (user_id, hash) values (${id}, ${hash})`;
  });
  console.log(`Super Admin created.\nEmail: ${email.data}\nTemporary password: ${password}`);
  console.log("Sign in and choose a new password. This one is not shown again.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
