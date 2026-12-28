import "server-only";
import postgres, { type TransactionSql } from "postgres";
import { databaseUrl } from "./database-url";
import { env } from "./env";
import { SHARES_CONNECTIONS } from "@/lib/platform";

const globalForDb = globalThis as unknown as { nexusSql?: postgres.Sql };

const connect = (max: number) =>
  // prepare: false keeps this working through a transaction-mode connection pooler.
  postgres(databaseUrl(env().DATABASE_URL), {
    max,
    idle_timeout: 20,
    connect_timeout: 10,
    prepare: false,
  });

async function transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  if (SHARES_CONNECTIONS) return (globalForDb.nexusSql ??= connect(5)).begin(work) as Promise<T>;
  // The pooler in front of the database keeps opening a connection each time cheap.
  const sql = connect(1);
  try {
    return (await sql.begin(work)) as T;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

export type Tx = TransactionSql;

/** Runs work as a signed-in user. Row-level security applies to every query. */
export async function withUser<T>(userId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  return transaction(async (tx) => {
    await tx`select set_config('nexus.user_id', ${userId}, true),
                    set_config('search_path', 'nexus', true),
                    set_config('role', 'nexus_app', true)`;
    return work(tx);
  });
}

/** Trusted server work with no signed-in user. Skips row-level security: use sparingly. */
export async function withSystem<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  return transaction(async (tx) => {
    await tx`select set_config('search_path', 'nexus', true)`;
    return work(tx);
  });
}
