import { neon, neonConfig } from "@neondatabase/serverless";
import { databaseUrl } from "../lib/database-url";

/**
 * Each request is one HTTPS call to Neon that holds a whole transaction. There is no connection to
 * open, and results come back as ready JSON text, so the Worker hardly computes anything.
 */
export class Sql {
  constructor(
    readonly parts: readonly string[],
    readonly values: readonly unknown[],
  ) {}
}
/** Every value becomes a parameter. Only another `sql` piece is inserted as text. */
export const sql = (parts: TemplateStringsArray, ...values: unknown[]) => new Sql(parts, values);

export function compile(query: Sql, params: unknown[] = []): { text: string; params: unknown[] } {
  let text = query.parts[0];
  query.values.forEach((value, i) => {
    if (value instanceof Sql) text += compile(value, params).text;
    else {
      params.push(value);
      text += `$${params.length}`;
    }
    text += query.parts[i + 1];
  });
  return { text, params };
}

/** One JSON text for each query. */
export const list = (q: Sql) => sql`select coalesce(json_agg(t), '[]')::text as j from (${q}) t`;
export const one = (q: Sql) =>
  sql`select coalesce((select row_to_json(t)::text from (${q}) t limit 1), 'null') as j`;
/** For a query that gives one JSON value. */
export const value = (q: Sql) => sql`select coalesce((${q})::text, 'null') as j`;
export type Env = { DATABASE_URL: string; CREDENTIALS_KEY?: string; ANTHROPIC_BASE_URL?: string };

let client: { url: string; query: ReturnType<typeof neon> } | undefined;

export async function transaction(env: Env, queries: Sql[]): Promise<string[]> {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set in Cloudflare.");
  if (client?.url !== env.DATABASE_URL) {
    // Only for tests on this computer, where scripts/local-neon.ts stands in for Neon.
    if (new URL(env.DATABASE_URL).hostname === "localhost")
      neonConfig.fetchEndpoint = "http://localhost:4444/sql";
    client = { url: env.DATABASE_URL, query: neon(databaseUrl(env.DATABASE_URL)) };
  }
  const { query } = client;
  const results = (await query.transaction(
    queries.map((q) => {
      const { text, params } = compile(q);
      return query.query(text, params);
    }),
  )) as { j?: string }[][];
  return results.map((rows) => rows[0]?.j ?? "null");
}

/** Any one of these permissions is enough. Null is for anyone who is signed in. */
export type Need = `${string}.${string}`[] | null;

export const enter = (
  token: string,
  need: Need,
  { system = false, temporary = false }: { system?: boolean; temporary?: boolean } = {},
) =>
  sql`select nexus.enter(decode(${token}, 'hex'), ${need}::text[], ${system}::boolean, ${temporary}::boolean)::text as j`;
