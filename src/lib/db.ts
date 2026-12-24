import "server-only";
import postgres, { type TransactionSql } from "postgres";
import { databaseUrl } from "./database-url";
import { env } from "./env";

const globalForDb = globalThis as unknown as { nexusSql?: postgres.Sql };

function client() {
  // prepare: false keeps this working through a transaction-mode connection pooler.
  return (globalForDb.nexusSql ??= postgres(databaseUrl(env().DATABASE_URL), {
    max: 5,
    idle_timeout: 20,
    connect_timeout: 10,
    prepare: false,
  }));
}

export type Tx = TransactionSql;

/** Runs work as a signed-in user. Row-level security applies to every query. */
export async function withUser<T>(userId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  return client().begin(async (tx) => {
    await tx`select set_config('nexus.user_id', ${userId}, true),
                    set_config('search_path', 'nexus', true),
                    set_config('role', 'nexus_app', true)`;
    return work(tx);
  }) as Promise<T>;
}

/** Trusted server work with no signed-in user. Skips row-level security: use sparingly. */
export async function withSystem<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  return client().begin(async (tx) => {
    await tx`select set_config('search_path', 'nexus', true)`;
    return work(tx);
  }) as Promise<T>;
}
