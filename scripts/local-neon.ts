// Stands in for Neon's HTTP address in tests: takes the same requests and runs them on a normal
// PostgreSQL. For this computer only. Usage: npm run local-neon
import { createServer } from "node:http";
import pg from "pg";

const PORT = 4444;
const pools = new Map<string, pg.Pool>();
// Neon sends every value as text, and the driver in the app turns it into its type.
const types = { getTypeParser: () => (v: string) => v } as unknown as pg.CustomTypesConfig;

type Query = { query: string; params: unknown[] };
const run = async (client: pg.PoolClient, { query, params }: Query) => {
  const r = await client.query({ text: query, values: params, types });
  const names = r.fields.map((f) => f.name);
  return {
    command: r.command,
    rowCount: r.rowCount,
    rowAsArray: true,
    fields: r.fields,
    rows: r.rows.map((row) => names.map((n) => row[n])),
  };
};

createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const url = String(req.headers["neon-connection-string"]);
  const target = new URL(url);
  target.searchParams.delete("sslmode");
  if (!pools.has(url))
    pools.set(url, new pg.Pool({ connectionString: target.toString(), max: 10 }));
  const client = await pools.get(url)!.connect();
  const send = (status: number, data: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(data));
  };
  try {
    const input = JSON.parse(body) as Query & { queries?: Query[] };
    if (!input.queries) return send(200, await run(client, input));
    await client.query("begin");
    const results = [];
    for (const q of input.queries) results.push(await run(client, q));
    await client.query("commit");
    send(200, { results });
  } catch (error) {
    await client.query("rollback").catch(() => {});
    const e = error as pg.DatabaseError;
    send(400, { message: e.message, code: e.code, constraint: e.constraint, detail: e.detail });
  } finally {
    client.release();
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Local stand-in for Neon on port ${PORT}`));
