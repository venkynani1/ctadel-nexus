// For when no Super Admin can sign in. Usage: npm run reset-password -- email@example.com
import postgres from "postgres";
import { databaseUrl } from "../src/lib/database-url";
import { temporaryPassword } from "../src/lib/password";
import { hashPassword } from "../src/lib/password-hash";

const email = process.argv[2]?.toLowerCase();
const { DATABASE_URL } = process.env;
if (!email || !DATABASE_URL) {
  console.error("Usage: npm run reset-password -- email@example.com (DATABASE_URL must be set)");
  process.exit(1);
}

const sql = postgres(databaseUrl(DATABASE_URL), { max: 1, prepare: false });
try {
  const password = temporaryPassword();
  const hash = await hashPassword(password);
  await sql.begin(async (tx) => {
    await tx`select set_config('search_path', 'nexus', true)`;
    const [user] = await tx`update profiles set must_change_password = true
      where lower(email) = ${email} and is_active returning id`;
    if (!user) throw new Error("No active user has this email.");
    await tx`insert into passwords (user_id, hash) values (${user.id}, ${hash})
      on conflict (user_id) do update set hash = excluded.hash, changed_at = now()`;
    await tx`delete from sessions where user_id = ${user.id}`;
    await tx`select write_audit('password_reset', 'profiles', ${user.id}, '{}')`;
  });
  console.log(`Temporary password for ${email}: ${password}\nIt is not shown again.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
