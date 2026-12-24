import { randomUUID } from "node:crypto";
import { loadEnvFile } from "node:process";
import postgres, { type TransactionSql } from "postgres";

try {
  loadEnvFile(".env.local");
} catch {
  // CI passes the variables directly.
}
export const sql = postgres(process.env.DATABASE_URL!, {
  max: 2,
  prepare: false,
  onnotice: () => {},
});

class Rollback extends Error {}

/** Runs a test inside a transaction that is always rolled back. */
export async function inTransaction(work: (tx: TransactionSql) => Promise<void>) {
  await sql
    .begin(async (tx) => {
      await tx`select set_config('search_path', 'nexus', true)`;
      await work(tx);
      throw new Rollback();
    })
    .catch((error) => {
      if (!(error instanceof Rollback)) throw error;
    });
}

export async function addUser(tx: TransactionSql, role: string) {
  const id = randomUUID();
  await tx`insert into auth.users (id) values (${id})`;
  await tx`insert into profiles (id, email, full_name, role_key)
           values (${id}, ${`${id}@example.test`}, ${`Test ${role}`}, ${role})`;
  return id;
}

/** Same settings as withUser in src/lib/db.ts. */
export async function actAs(tx: TransactionSql, userId: string) {
  await tx`select set_config('nexus.user_id', ${userId}, true), set_config('role', 'nexus_app', true)`;
}
export async function actAsOwner(tx: TransactionSql) {
  await tx`select set_config('nexus.user_id', '', true), set_config('role', 'none', true)`;
}

/** Expects a statement to fail without ending the surrounding transaction. */
export async function refused(tx: TransactionSql, work: (sp: TransactionSql) => Promise<unknown>) {
  try {
    await tx.savepoint(async (sp) => {
      await work(sp);
    });
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("The database allowed this, but it should have refused.");
}
