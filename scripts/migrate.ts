// Applies database/migrations in order, each in its own transaction.
import { readdirSync, readFileSync } from "node:fs";
import postgres from "postgres";
import { databaseUrl } from "../src/lib/database-url";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set. See .env.example.");

const sql = postgres(databaseUrl(url), { max: 1, prepare: false, onnotice: () => {} });
const dir = new URL("../database/migrations/", import.meta.url);

try {
  await sql`create schema if not exists nexus`;
  await sql`create table if not exists nexus.schema_migrations (
    name text primary key, applied_at timestamptz not null default now())`;
  await sql`alter table nexus.schema_migrations enable row level security`;
  const done = new Set((await sql`select name from nexus.schema_migrations`).map((r) => r.name));
  for (const name of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    if (done.has(name)) continue;
    await sql.begin(async (tx) => {
      await tx.unsafe(readFileSync(new URL(name, dir), "utf8"));
      await tx`insert into nexus.schema_migrations (name) values (${name})`;
    });
    console.log(`applied ${name}`);
  }
  console.log("Database is up to date.");
} finally {
  await sql.end();
}
