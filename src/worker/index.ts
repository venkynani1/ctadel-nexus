import { createHash, createHmac, randomBytes } from "node:crypto";
import { sessionCookie } from "../lib/cookies";
import { AUDIT_ROWS } from "../lib/audit";
import { ACTIONS_BY_NAME, actionError, FILE_NEEDS, UPLOAD, type Context } from "./actions";
import { enter, list, one, sql, transaction, value, type Env, type Need, type Sql } from "./db";
import { AiError } from "./ai/client";
import templates from "./generated/templates.bin";
import packed from "./generated/templates.json";
import {
  accountLogos,
  id,
  NotFound,
  PAGES,
  participation,
  readAudit,
  readYear,
  reportData,
} from "./pages";

/**
 * The server side of the app. It stays within Cloudflare's free 10 ms of processor time because it
 * only checks, asks the database once and passes the answer on. Pages, figures and files are made in
 * the browser, and the slow part of a password check too.
 */
const HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
};
const reply = (text: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(text, {
    status,
    headers: { ...HEADERS, "Content-Type": "application/json", ...headers },
  });
const say = (error: string, status: number) => reply(JSON.stringify({ error }), status);
/** The database already wrote each part as JSON, so they are only put side by side. */
const together = (parts: Record<string, string>) =>
  reply(
    `{${Object.entries(parts)
      .map(([k, v]) => `"${k}":${v}`)
      .join(",")}}`,
  );

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const cookieName = (url: URL) => sessionCookie(url.origin);
/** The database keeps and compares only the SHA-256 of a session token. */
function session(request: Request, url: URL): string {
  const found = (request.headers.get("cookie") ?? "")
    .split(/;\s*/)
    .find((c) => c.startsWith(`${cookieName(url)}=`));
  return found ? sha256(found.slice(cookieName(url).length + 1)) : "";
}
const setCookie = (url: URL, token: string, maxAge: number) =>
  `${cookieName(url)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${url.protocol === "https:" ? "; Secure" : ""}`;
const MONTH = 30 * 24 * 60 * 60;
/** Cloudflare sets this itself, so a visitor cannot make one up. */
const visitor = (request: Request) => request.headers.get("cf-connecting-ip") ?? "unknown";

async function ask(
  c: Context,
  need: Need,
  queries: Record<string, Sql>,
): Promise<Record<string, string>> {
  const names = Object.keys(queries);
  const [me, ...rest] = await transaction(c.env, [enter(c.token, need), ...Object.values(queries)]);
  return { me, ...Object.fromEntries(names.map((n, i) => [n, rest[i]])) };
}

/** What each private file is for. Anything else is not handed out. */
const templateNeed = (name: string): Need =>
  name === "trainer-evaluation.docx"
    ? FILE_NEEDS.trainer_evaluation
    : name === "training-feedback.docx" ||
        name.startsWith("fonts/Liberation") ||
        name === "hexaware-logo.jpeg"
      ? FILE_NEEDS.training_feedback
      : name === "training-report.pptx" ||
          name === "training-report.parts.json" ||
          name === "fonts/Carlito-Regular.ttf"
        ? FILE_NEEDS.training_reports
        : null;
const files = packed.files as unknown as Record<string, [number, number]>;
const template = (name: string) => new Uint8Array(templates, ...files[name]);
const bytes = (data: Uint8Array, type: string) =>
  new Response(data as Uint8Array<ArrayBuffer>, { headers: { ...HEADERS, "Content-Type": type } });

/** One piece of a stored workbook. In pieces, a 4 MB file never has to pass through at once. */
const PIECE = 600_000;

async function read(path: string, url: URL, c: Context): Promise<Response> {
  const q = url.searchParams;
  if (path.startsWith("page/")) {
    const page = Object.hasOwn(PAGES, path.slice(5)) ? PAGES[path.slice(5)] : null;
    if (!page) throw new NotFound();
    if (path === "page/me") {
      // Asked on the sign-in page too, where being nobody is no fault.
      try {
        const [me] = await transaction(c.env, [enter(c.token, null, { temporary: true })]);
        return together({ me });
      } catch (cause) {
        if ((cause as { code?: string }).code === "NX401") return together({ me: "null" });
        throw cause;
      }
    }
    return together(await ask(c, page.need, page.queries(q)));
  }
  switch (path) {
    case "report-data":
      return together(
        await ask(c, ["dashboard.view", "training_reports.view"], reportData(q.get("stamp") ?? "")),
      );
    case "participation":
      return together(
        await ask(c, FILE_NEEDS.training_reports, { rows: list(participation(readYear(q))) }),
      );
    case "report-logos":
      return together(
        await ask(c, FILE_NEEDS.training_reports, {
          logos: list(sql`select id, name from (${accountLogos}) l`),
        }),
      );
    case "template": {
      const name = q.get("name") ?? "";
      const need = Object.hasOwn(files, name) ? templateNeed(name) : null;
      if (!need) throw new NotFound();
      await transaction(c.env, [enter(c.token, need)]);
      return bytes(template(name), "application/octet-stream");
    }
    case "logo": {
      const { logo } = await ask(c, ["master_data.view", "training_reports.export"], {
        logo: one(sql`select l.deck, encode(f.data, 'base64') as data from (${accountLogos}) l
          left join stored_files f on f.path = l.path where l.id = ${id(q)}::uuid`),
      });
      const found = JSON.parse(logo) as { deck: string | null; data: string | null } | null;
      if (!found) throw new NotFound();
      const data = found.data
        ? Buffer.from(found.data, "base64")
        : template(`logos/${(packed.logos as Record<string, string>)[found.deck!]}`);
      return bytes(data, data[0] === 0x89 ? "image/png" : "image/jpeg");
    }
    case "workbook": {
      // The workbook holds employee details, so it needs more than read access.
      const part = Math.max(0, Math.min(99, Number.parseInt(q.get("part") ?? "", 10) || 0));
      const parts = await ask(c, ["master_data.export", "master_data.manage"], {
        file: one(sql`
          select v.file_name as name, ceil(octet_length(f.data) / ${PIECE}::float)::int as parts,
                 translate(encode(substring(f.data from ${part * PIECE + 1}::int for ${PIECE}::int), 'base64'), E'\n', '') as data
          from workbook_versions v join stored_files f on f.path = v.storage_path where v.id = ${id(q)}::uuid`),
        ...(part === 0 &&
          !q.has("reuse") && {
            logged: sql`select write_audit('file_downloaded', 'workbook_versions', id::text, '{}')
              from workbook_versions where id = ${id(q)}::uuid`,
          }),
      });
      if (parts.file === "null") throw new NotFound();
      return together({ file: parts.file });
    }
    case "audit-export": {
      const rows = readAudit(q, 2000);
      return together(
        await ask(c, ["administration.export"], {
          rows: list(rows),
          // Logged by the server with the first piece, however the browser goes on.
          ...(!q.has("before") && {
            logged: sql`select write_audit('audit_exported', 'audit_logs', null,
              jsonb_build_object('rows', (select count(*) from (${readAudit(q, AUDIT_ROWS)}) r)))`,
          }),
        }),
      );
    }
  }
  throw new NotFound();
}

const HEX = /^[0-9a-f]{64}$/;

async function write(path: string, request: Request, url: URL, c: Context): Promise<Response> {
  if (path === "upload") {
    // Text that goes to the database as it is. open_import() checks every value in it.
    const data = await request.text();
    if (!data || data.length > 1_500_000) return say("This piece is too large.", 413);
    await transaction(c.env, [
      enter(c.token, UPLOAD),
      sql`insert into upload_parts (upload_id, kind, position, data, created_by)
          values (${id(url.searchParams)}::uuid, ${url.searchParams.get("kind")},
                  ${url.searchParams.get("part")}::int, ${data}, current_user_id())
          on conflict (upload_id, kind, position) do update set data = excluded.data`,
    ]);
    return reply("{}");
  }
  if (path === "logo") {
    const data = await request.text();
    if (data.length > 1_400_000) return say("Use a picture under 1 MB.", 413);
    // The type comes from the picture itself, not from its name.
    const type = data.startsWith("iVBORw0KGgo") ? "png" : data.startsWith("/9j/") ? "jpg" : null;
    if (!type) return say("Use a PNG or JPEG picture.", 400);
    const stored = `account_logo/${crypto.randomUUID()}/logo.${type}`;
    await transaction(c.env, [
      enter(c.token, UPLOAD),
      sql`insert into stored_files (path, data) values (${stored}, decode(${data}, 'base64'))`,
      sql`update accounts set logo_path = ${stored} where id = ${id(url.searchParams)}::uuid`,
    ]);
    return reply(JSON.stringify({ success: "Logo saved. New presentations use it." }));
  }

  // A file for the AI is handed on without being read. What it is stands in the address.
  const file = path === "do/read-requirement" && url.searchParams.has("type");
  const form = file ? url.searchParams : new URLSearchParams(await request.text());
  const email = (form.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const key = form.get("key") ?? "";
  switch (path) {
    case "sign-in-settings": {
      const [found] = await transaction(c.env, [
        value(sql`select nexus.sign_in_settings(${email}, ${visitor(request)})`),
      ]);
      const settings = JSON.parse(found) as { kdf?: string | null; error?: string };
      // The same made-up answer every time, so nobody learns which emails have an account.
      if (!settings.error && !settings.kdf)
        settings.kdf = `scrypt$32768$8$3$${createHmac(
          "sha256",
          c.env.CREDENTIALS_KEY || c.env.DATABASE_URL,
        )
          .update(`salt:${email}`)
          .digest()
          .subarray(0, 16)
          .toString("base64url")}`;
      return reply(JSON.stringify(settings));
    }
    case "sign-in": {
      if (!HEX.test(key)) return say("Sign in again.", 400);
      const token = randomBytes(32).toString("base64url");
      const [answer] = await transaction(c.env, [
        value(sql`select nexus.sign_in(${email}, ${visitor(request)}, decode(${key}, 'hex'),
          decode(${sha256(token)}, 'hex'), decode(${c.token}, 'hex'))`),
      ]);
      return reply(
        answer,
        200,
        answer.includes('"redirect"') ? { "Set-Cookie": setCookie(url, token, MONTH) } : {},
      );
    }
    case "sign-out":
      await transaction(c.env, [
        sql`delete from nexus.sessions where token_hash = decode(${c.token}, 'hex')`,
      ]);
      return reply('{"redirect":"/login"}', 200, { "Set-Cookie": setCookie(url, "", 0) });
    case "password-settings": {
      const [, kdf] = await transaction(c.env, [
        enter(c.token, null, { temporary: true }),
        value(sql`select to_json(own_password_settings())`),
      ]);
      return together({ kdf });
    }
    case "change-password": {
      if (!HEX.test(key)) return say("Try again.", 400);
      const token = randomBytes(32).toString("base64url");
      try {
        const [, answer] = await transaction(c.env, [
          enter(c.token, null, { temporary: true }),
          value(sql`select change_password(decode(${key}, 'hex'), ${form.get("hash")},
            decode(${sha256(token)}, 'hex'))`),
        ]);
        return reply(
          answer,
          200,
          answer.includes('"error"') ? {} : { "Set-Cookie": setCookie(url, token, MONTH) },
        );
      } catch (cause) {
        return reply(JSON.stringify(actionError(cause)));
      }
    }
  }
  const name = path.startsWith("do/") ? path.slice(3) : "";
  if (!Object.hasOwn(ACTIONS_BY_NAME, name)) throw new NotFound();
  try {
    return reply(
      JSON.stringify(
        await ACTIONS_BY_NAME[name].run(
          form,
          c,
          file ? new Uint8Array(await request.arrayBuffer()) : undefined,
        ),
      ),
    );
  } catch (cause) {
    return reply(JSON.stringify(actionError(cause)));
  }
}

const REFUSALS: Record<string, [number, string]> = {
  NX401: [401, "Sign in again, then try once more."],
  NX403: [403, "You do not have permission to do this."],
  NX428: [428, "Replace the temporary password first."],
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.slice("/api/".length);
    try {
      if (path === "health") {
        await transaction(env, [sql`select 1`]);
        return reply('{"status":"ok"}');
      }
      const c: Context = { env, token: session(request, url) };
      if (request.method === "GET") return await read(path, url, c);
      if (request.method !== "POST") return say("Not allowed.", 405);
      // Other sites cannot send this header without permission, which they never get.
      if (
        request.headers.get("x-nexus") !== "1" ||
        (request.headers.get("origin") ?? url.origin) !== url.origin
      )
        return say("This request did not come from the app.", 403);
      return await write(path, request, url, c);
    } catch (cause) {
      if (cause instanceof NotFound) return say("Not found.", 404);
      if (cause instanceof AiError) return say(cause.message, 409);
      const { code, name } = cause as { code?: string; name?: string };
      const refusal = REFUSALS[code ?? ""];
      if (refusal) return say(refusal[1], refusal[0]);
      // Only the kind of fault: messages can hold values people typed.
      console.error("request failed", path, name, code);
      return say(
        path === "health" ? "unavailable" : "This did not work. Try again.",
        path === "health" ? 503 : 500,
      );
    }
  },
};
