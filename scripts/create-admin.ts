// Creates the first Super Admin. Usage: npm run create-admin -- "Full Name" email@example.com
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { z } from "zod";
import { temporaryPassword } from "../src/lib/password";

const [, , fullName, rawEmail] = process.argv;
const email = z.email().safeParse(rawEmail?.toLowerCase());
const { DATABASE_URL, SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
if (!fullName?.trim() || !email.success) {
  console.error('Usage: npm run create-admin -- "Full Name" email@example.com');
  process.exit(1);
}
if (!DATABASE_URL || !SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  console.error("Set DATABASE_URL, SUPABASE_URL and SUPABASE_SECRET_KEY first. See .env.example.");
  process.exit(1);
}

const sql = postgres(DATABASE_URL, { max: 1, prepare: false });
const auth = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
}).auth.admin;
try {
  const [existing] = await sql`
    select 1 from nexus.profiles where role_key = 'super_admin' and is_active`;
  if (existing) throw new Error("A Super Admin already exists. Add more users in the app.");
  const password = temporaryPassword();
  const { data, error } = await auth.createUser({
    email: email.data,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  try {
    await sql`insert into nexus.profiles (id, email, full_name, role_key)
              values (${data.user.id}, ${email.data}, ${fullName.trim()}, 'super_admin')`;
  } catch (cause) {
    await auth.deleteUser(data.user.id);
    throw cause;
  }
  console.log(`Super Admin created.\nEmail: ${email.data}\nTemporary password: ${password}`);
  console.log("Sign in and choose a new password. This one is not shown again.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
