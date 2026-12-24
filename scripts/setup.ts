import { readdirSync, readFileSync } from "node:fs";
import postgres from "postgres";
import { databaseUrl } from "../src/lib/database-url";
import { hashPassword } from "../src/lib/password-hash";

export const connect = (url: string) =>
  postgres(databaseUrl(url), { max: 1, prepare: false, onnotice: () => {} });

const MIGRATIONS = new URL("../database/migrations/", import.meta.url);

/** Applies database/migrations in order, each in its own transaction. */
export async function migrate(sql: postgres.Sql) {
  await sql`create schema if not exists nexus`;
  await sql`create table if not exists nexus.schema_migrations (
    name text primary key, applied_at timestamptz not null default now())`;
  await sql`alter table nexus.schema_migrations enable row level security`;
  const done = new Set((await sql`select name from nexus.schema_migrations`).map((r) => r.name));
  for (const name of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    if (done.has(name)) continue;
    await sql.begin(async (tx) => {
      await tx.unsafe(readFileSync(new URL(name, MIGRATIONS), "utf8"));
      await tx`insert into nexus.schema_migrations (name) values (${name})`;
    });
    console.log(`applied ${name}`);
  }
  console.log("Database is up to date.");
}

export async function hasSuperAdmin(sql: postgres.Sql) {
  const rows = await sql`
    select 1 from nexus.profiles where role_key = 'super_admin' and is_active`;
  return rows.length > 0;
}

/** The password is temporary: the app asks for a new one at the first sign-in. */
export async function addSuperAdmin(
  sql: postgres.Sql,
  person: { fullName: string; email: string; password: string },
) {
  const hash = await hashPassword(person.password);
  await sql.begin(async (tx) => {
    const [{ id }] = await tx`insert into nexus.profiles (email, full_name, role_key)
      values (${person.email}, ${person.fullName}, 'super_admin') returning id`;
    await tx`insert into nexus.passwords (user_id, hash) values (${id}, ${hash})`;
  });
}
