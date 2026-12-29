import { z } from "zod";
import { databaseMessage } from "../lib/form-error";
import { CHECKED_ACTIONS, PERMISSION_ROWS } from "../lib/modules";
import { COLUMN_KEYS, REPORT_FIELDS, type ReportRow } from "../lib/reports/figures";
import { pairKey, unclearPairs } from "../lib/reports/repeats";
import { requirementForm, toValues, type Requirement } from "../lib/requirement";
import { providerAddress } from "./ai/address";
import { AiError, askForObject, type AiConfig, type AiConnection, type AiInput } from "./ai/client";
import { extractRequirement } from "./ai/extract-requirement";
import { findRepeats, MOST } from "./ai/find-repeats";
import { organizeComments } from "./ai/organize-comments";
import { canEncrypt, decrypt, encrypt } from "./crypto";
import { enter, Sql, sql, transaction, value, type Env, type Need } from "./db";

export type Result = Record<string, unknown> | null;
export type Context = { env: Env; token: string };
type Action = {
  need: Need;
  run: (form: URLSearchParams, c: Context, file?: Uint8Array) => Promise<Result>;
};

const uuid = z.uuid();
const target = (form: URLSearchParams) => uuid.parse(form.get("id"));

/** Runs queries as the signed-in person, after checking the permission in the same transaction. */
async function as(c: Context, need: Need, queries: Sql[], system = false) {
  const [user, ...rest] = await transaction(c.env, [enter(c.token, need, { system }), ...queries]);
  return { user: () => JSON.parse(user), results: rest };
}

/** A password as the browser made it. The database refuses weaker settings than these. */
const passwordHash = z.string().regex(/^scrypt\$32768\$8\$3\$[\w-]{22}\$[\w-]{43}$/);

const role = z.enum(["super_admin", "admin", "viewer"]);
const person = z.string().trim().min(1).max(120);
const offered = PERMISSION_ROWS.flatMap((module) =>
  CHECKED_ACTIONS[module].map((action) => ({ module, action })),
);
const offeredRows = sql`jsonb_to_recordset(${JSON.stringify(offered)}::jsonb) as o(module text, action text)`;

const json = (v: unknown) => JSON.stringify(v);
const audit = (action: string, entity: string, id: string | null, details: unknown = {}) =>
  sql`select write_audit(${action}, ${entity}, ${id}::text, ${json(details)}::jsonb)`;

/** Null when the key was locked with another CREDENTIALS_KEY than the server has now. */
function unlock(hex: string) {
  try {
    return decrypt(Buffer.from(hex, "hex"), "ai");
  } catch {
    return null;
  }
}

/** With `replacing`, a saved key that cannot be read counts as none, so that it can be replaced. */
async function connection(c: Context, need: Need, extra: Sql[] = [], replacing = false) {
  const { user, results } = await as(
    c,
    need,
    [
      value(sql`select json_build_object('config', i.config, 'key', encode(k.ciphertext, 'hex'))
        from integrations i join integration_credentials k on k.integration_key = i.key
        where i.key = 'ai' and i.status = 'connected'`),
      ...extra,
    ],
    true,
  );
  const found = JSON.parse(results[0]) as { config: AiConfig; key: string } | null;
  const apiKey = found && unlock(found.key);
  if (found && apiKey === null && !replacing)
    throw new AiError(
      "The saved AI key cannot be read, because CREDENTIALS_KEY on the server has changed. A Super Admin can enter the AI key again.",
    );
  return {
    user,
    results: results.slice(1),
    connection:
      found && apiKey !== null
        ? { ...found.config, apiKey, anthropicUrl: c.env.ANTHROPIC_BASE_URL }
        : null,
  };
}
const hourlyLimit = value(
  sql`select hit_rate_limit('ai:' || nexus.current_user_id(), 40, '1 hour')`,
);

/** A tiny request with no company data. Throws AiError when the connection does not work. */
const test = (c: AiConnection) =>
  askForObject(c, {
    system: "This is a connection test. Set ok to true.",
    input: { text: "Connection test." },
    schema: z.object({ ok: z.boolean() }),
    name: "connection_test",
  });

const requirementColumns = (r: Requirement) => sql`
  select account_named(${r.account}::text) as account_id, ${r.course}::text as course_title,
    ${r.topics}::text[] as topics, ${r.trainer_profile}::text as trainer_profile,
    ${r.start_date}::date as tentative_start, ${r.end_date}::date as tentative_end,
    ${r.dates_text}::text as dates_text, ${r.duration}::text as duration_text, ${r.mode}::text as mode,
    ${r.location}::text as location, ${r.participants}::int as participants,
    ${r.lab_requirements}::text as lab_requirements,
    ${r.additional_instructions}::text as additional_instructions`;
const REQUIREMENT = `account_id, course_title, topics, trainer_profile, tentative_start, tentative_end,
  dates_text, duration_text, mode, location, participants, lab_requirements, additional_instructions`;
const requirementNames = new Sql([REQUIREMENT], []);

export const UPLOAD: Need = ["master_data.manage"];

export const ACTIONS_BY_NAME: Record<string, Action> = {
  "save-name": {
    need: null,
    async run(form, c) {
      const name = person.safeParse(form.get("fullName"));
      if (!name.success) return { error: "Enter a name of up to 120 characters." };
      await as(c, null, [sql`select update_own_name(${name.data})`]);
      return { success: "Name saved." };
    },
  },
  "create-user": {
    need: ["administration.create"],
    async run(form, c) {
      const parsed = z
        .object({
          fullName: person,
          email: z
            .email()
            .max(254)
            .transform((v) => v.toLowerCase()),
          role,
          hash: passwordHash,
        })
        .safeParse(Object.fromEntries(form));
      if (!parsed.success) return { error: "Enter a full name, a valid email and a role." };
      const { fullName, email, role: roleKey, hash } = parsed.data;
      const id = crypto.randomUUID();
      try {
        await as(c, this.need, [
          sql`insert into profiles (id, email, full_name, role_key)
              values (${id}::uuid, ${email}, ${fullName}, ${roleKey})`,
          sql`select set_password(${id}::uuid, ${hash})`,
        ]);
      } catch (cause) {
        if ((cause as { constraint?: string }).constraint === "profiles_email_key")
          return { error: "A user with this email already exists." };
        return { error: databaseMessage(cause) };
      }
      return { done: true };
    },
  },
  "update-user": {
    need: ["administration.edit"],
    async run(form, c) {
      const parsed = z
        .object({
          fullName: person,
          role,
          active: z.enum(["true", "false"]).transform((v) => v === "true"),
        })
        .safeParse(Object.fromEntries(form));
      if (!parsed.success) return { error: "Enter a full name, a role and a status." };
      const { fullName, role: roleKey, active } = parsed.data;
      const { results } = await as(c, this.need, [
        sql`update profiles set full_name = ${fullName}, role_key = ${roleKey}, is_active = ${active}::boolean
            where id = ${target(form)}::uuid returning id::text as j`,
      ]);
      return results[0] === "null"
        ? { error: "This user no longer exists." }
        : { success: "User saved." };
    },
  },
  "reset-password": {
    need: ["administration.edit"],
    async run(form, c) {
      const hash = passwordHash.parse(form.get("hash"));
      const { results } = await as(c, this.need, [
        sql`select case when ${target(form)}::uuid = current_user_id() then 'own' end as j`,
        value(
          sql`select to_json(case when ${target(form)}::uuid <> current_user_id()
              then reset_user_password(${target(form)}::uuid, ${hash}) end)`,
        ),
      ]);
      if (results[0] === "own") return { error: "Change your own password under Settings." };
      const name = JSON.parse(results[1]) as string | null;
      return name ? { name } : { error: "Only a Super Admin can reset a Super Admin's password." };
    },
  },
  "revoke-sessions": {
    need: ["administration.edit"],
    async run(form, c) {
      const { results } = await as(c, this.need, [
        value(sql`select revoke_sessions(${target(form)}::uuid)`),
      ]);
      const n = Number(results[0]);
      return {
        success: n
          ? `Signed out on ${n} ${n === 1 ? "device" : "devices"}.`
          : "Not signed in on any device.",
      };
    },
  },
  /** Saves one user's exceptions. "role" means follow the role, so no row is kept. */
  "save-overrides": {
    need: ["administration.manage"],
    async run(form, c) {
      const id = target(form);
      const rows = offered.flatMap(({ module, action }) => {
        const v = form.get(`${module}.${action}`);
        return v === "allow" || v === "deny" ? [{ module, action, granted: v === "allow" }] : [];
      });
      const wanted = sql`jsonb_to_recordset(${json(rows)}::jsonb) as w(module text, action text, granted boolean)`;
      // Touch only what changed, so the audit log records real changes.
      await as(c, this.need, [
        sql`delete from user_permissions u using ${offeredRows}
            where u.user_id = ${id}::uuid and u.module = o.module and u.action = o.action
              and not exists (select 1 from ${wanted} where w.module = u.module and w.action = u.action)`,
        sql`insert into user_permissions as u (user_id, module, action, granted)
            select ${id}::uuid, w.module, w.action, w.granted from ${wanted}
            on conflict (user_id, module, action) do update set granted = excluded.granted, updated_at = now()
            where u.granted is distinct from excluded.granted`,
      ]);
      return { success: "Permissions saved." };
    },
  },
  "save-role": {
    need: ["administration.manage"],
    async run(form, c) {
      const key = z.enum(["admin", "viewer"]).parse(form.get("id"));
      const rows = offered.filter((o) => form.get(`${o.module}.${o.action}`) === "on");
      const wanted = sql`jsonb_to_recordset(${json(rows)}::jsonb) as w(module text, action text)`;
      await as(c, this.need, [
        sql`delete from role_permissions r using ${offeredRows}
            where r.role_key = ${key} and r.module = o.module and r.action = o.action
              and not exists (select 1 from ${wanted} where w.module = r.module and w.action = r.action)`,
        sql`insert into role_permissions (role_key, module, action)
            select ${key}, w.module, w.action from ${wanted}
            where not exists (select 1 from role_permissions r where r.role_key = ${key}
                                and r.module = w.module and r.action = w.action)`,
      ]);
      return { success: "Role saved." };
    },
  },

  "save-ai": {
    need: ["integrations.manage"],
    async run(form, c) {
      if (!canEncrypt())
        return {
          error: "Set CREDENTIALS_KEY on the server first. The deployment guide explains how.",
        };
      const parsed = z
        .object({
          provider: z.enum(["anthropic", "compatible"]),
          model: z
            .string()
            .trim()
            .regex(/^[\w.:/@-]{2,120}$/, "Enter the model name exactly as the provider writes it."),
          baseUrl: z.string().trim().max(300),
          apiKey: z.string().trim().max(500),
        })
        .safeParse(Object.fromEntries(form));
      if (!parsed.success) return { error: parsed.error.issues[0].message };
      const { provider, model } = parsed.data;
      const baseUrl = provider === "compatible" ? providerAddress(parsed.data.baseUrl) : null;
      if (provider === "compatible" && !baseUrl)
        return {
          error: "Enter the provider's public https address, such as https://api.example.com/v1.",
        };
      const { connection: before } = await connection(c, this.need, [], true);
      // A saved key is never sent to a different provider or address.
      const kept =
        before?.provider === provider && before.baseUrl === baseUrl ? before.apiKey : null;
      const apiKey = parsed.data.apiKey || kept;
      if (!apiKey) return { error: "Enter the API key for this provider." };
      const config: AiConfig = { provider, model, baseUrl };
      try {
        await test({ ...config, apiKey, anthropicUrl: c.env.ANTHROPIC_BASE_URL });
      } catch (cause) {
        if (cause instanceof AiError) return { error: `Not saved. ${cause.message}` };
        throw cause;
      }
      await as(
        c,
        this.need,
        [
          sql`insert into integration_credentials (integration_key, ciphertext, hint)
              values ('ai', decode(${encrypt(apiKey, "ai").toString("hex")}, 'hex'), ${apiKey.slice(-4)})
              on conflict (integration_key) do update
              set ciphertext = excluded.ciphertext, hint = excluded.hint, updated_at = now()`,
          sql`update integrations set status = 'connected', config = ${json(config)}::jsonb,
              last_success_at = now(), last_error = null where key = 'ai'`,
          audit("ai_connected", "integrations", "ai", { provider, model }),
        ],
        true,
      );
      return { success: "Connected. The test request worked." };
    },
  },
  "test-ai": {
    need: ["integrations.manage"],
    async run(_, c) {
      const { connection: ai } = await connection(c, this.need);
      if (!ai) return { error: "Connect a provider first." };
      let problem: string | null = null;
      try {
        await test(ai);
      } catch (cause) {
        if (!(cause instanceof AiError)) throw cause;
        problem = cause.message;
      }
      await as(c, this.need, [
        sql`update integrations set last_error = ${problem}::text,
            last_success_at = case when ${problem === null}::boolean then now() else last_success_at end
            where key = 'ai'`,
      ]);
      return problem ? { error: problem } : { success: "The connection works." };
    },
  },
  "disconnect-ai": {
    need: ["integrations.manage"],
    async run(_, c) {
      await as(
        c,
        this.need,
        [
          sql`delete from integration_credentials where integration_key = 'ai'`,
          sql`update integrations set status = 'not_connected', config = '{}', last_error = null where key = 'ai'`,
          audit("ai_disconnected", "integrations", "ai"),
        ],
        true,
      );
      return { success: "Disconnected. The saved key is deleted." };
    },
  },

  /** Every value of the preview was checked and compared by the database. See open_import(). */
  "open-import": {
    need: UPLOAD,
    async run(form, c) {
      const about = z
        .object({
          untitled: z.array(z.object({ sheet: z.string().max(100), row: z.int() })).max(5000),
          extraColumns: z.array(z.string().max(300)).max(300),
          sheets: z.array(z.string().max(100)).max(50),
          notes: z.array(z.string().max(5000)).max(50),
        })
        .parse(JSON.parse(form.get("about")!));
      const parts = z
        .partialRecord(z.enum(["file", "rows", "attendance"]), z.int().min(0).max(100))
        .parse(JSON.parse(form.get("parts")!));
      const from = form.get("from") ? uuid.parse(form.get("from")) : null;
      const { results } = await as(c, this.need, [
        sql`select open_import(${uuid.parse(form.get("upload"))}::uuid, ${form.get("kind")},
              ${form.get("name") ?? ""}, ${from}::uuid, ${json(parts)}::jsonb, ${json(about)}::jsonb)::text as j`,
      ]);
      return { redirect: `/master-data/${results[0]}` };
    },
  },
  "confirm-import": {
    need: UPLOAD,
    async run(form, c) {
      const id = target(form);
      try {
        await as(c, this.need, [sql`select confirm_import(${id}::uuid)`]);
      } catch (cause) {
        if (String((cause as { code?: string }).code).startsWith("NX")) throw cause;
        let message = "The import failed and nothing was changed.";
        try {
          message = databaseMessage(cause);
        } catch {
          console.error("import failed", (cause as { code?: string }).code);
        }
        await as(c, this.need, [
          sql`update import_runs set error = ${message} where version_id = ${id}::uuid and status = 'preview'`,
        ]);
        return { error: message };
      }
      return { success: "Import finished." };
    },
  },
  "reject-import": {
    need: UPLOAD,
    async run(form, c) {
      await as(c, this.need, [
        sql`select lock_imports()`,
        sql`select close_preview(${target(form)}::uuid)`,
      ]);
      return { redirect: "/master-data" };
    },
  },

  "show-account-as": {
    need: UPLOAD,
    async run(form, c) {
      const name = z.string().trim().min(1).max(200).safeParse(form.get("name"));
      if (!name.success) return { error: "Enter the account name to show." };
      const { results } = await as(c, this.need, [
        sql`select show_account_as(${target(form)}::uuid, ${name.data})::text as j`,
      ]);
      return { redirect: `/master-data/accounts/${results[0]}` };
    },
  },
  "separate-account": {
    need: UPLOAD,
    async run(form, c) {
      await as(c, this.need, [
        sql`update accounts set merged_into = null where id = ${target(form)}::uuid`,
      ]);
      return { success: "Separated." };
    },
  },
  "remove-logo": {
    need: UPLOAD,
    async run(form, c) {
      await as(c, this.need, [
        sql`update accounts set logo_path = null where id = ${target(form)}::uuid`,
      ]);
      return { success: "The uploaded logo is no longer used." };
    },
  },

  "save-source": {
    need: UPLOAD,
    async run(form, c) {
      const kind = z.enum(["requirement_status", "ctadel_metrics"]).safeParse(form.get("workbook"));
      if (!kind.success) return { error: "Choose a workbook." };
      const names = z.array(z.string().max(100)).max(50);
      const all = names.parse(form.getAll("sheet"));
      const counted = new Set(names.parse(form.getAll("counted")));
      if (all.length && !all.some((s) => counted.has(s)))
        return { error: "Keep at least one sheet in the reports." };
      const leftOut = all.filter((s) => !counted.has(s));
      await as(c, this.need, [
        // The other workbook has other sheets, so it starts with all of them.
        sql`update reporting_sources r set
              left_out_sheets = case when w.id = r.workbook_id then ${leftOut}::text[] else '{}' end,
              workbook_id = w.id
            from master_workbooks w where w.kind = ${kind.data}`,
        sql`select write_audit('report_source_changed', 'reporting_sources', null,
              jsonb_build_object('workbook', ${kind.data}::text, 'left_out',
                (select left_out_sheets from reporting_sources where report_type = 'monthly')))`,
      ]);
      return { success: "Saved. New reports and the dashboard use this source." };
    },
  },
  "save-statuses": {
    need: UPLOAD,
    async run(form, c) {
      const columns = [...form.entries()].flatMap(([name, v]) => {
        const key = /^column_(\w{1,30})$/.exec(name)?.[1];
        return key && (v === "" || (COLUMN_KEYS as string[]).includes(v))
          ? [{ key, column: v || null }]
          : [];
      });
      const words = z.array(z.string().min(1).max(100)).max(100).parse(form.getAll("word"));
      const keys = form.getAll("meaning");
      const meant = words.flatMap((word, i) =>
        keys[i] ? [{ word: word.toLowerCase(), key: keys[i].slice(0, 30) }] : [],
      );
      try {
        await as(c, this.need, [
          sql`update training_statuses s set report_column = x."column"
              from jsonb_to_recordset(${json(columns)}::jsonb) as x(key text, "column" text) where s.key = x.key`,
          sql`insert into status_mappings (source_status, status_key)
              select distinct on (x.word) x.word, x.key
              from jsonb_to_recordset(${json(meant)}::jsonb) as x(word text, key text)
              on conflict (source_status) do update set status_key = excluded.status_key`,
          audit("report_statuses_changed", "training_statuses", null),
        ]);
      } catch (cause) {
        if ((cause as { code?: string }).code === "23503")
          return { error: "Choose a status from the list." };
        throw cause;
      }
      return { success: "Saved. New reports count statuses this way." };
    },
  },

  /** Suggests field values from what the browser read. Nothing is saved until the person confirms. */
  "read-requirement": {
    need: ["vendor_enquiry.create"],
    async run(form, c, file) {
      const type = z
        .enum(["image/png", "image/jpeg", "image/webp", "application/pdf"])
        .nullable()
        .parse(form.get("type"));
      const text = form.get("text") ?? "";
      if (type ? !file?.length || file.length > 5_700_000 : !text || text.length > 60_000)
        return { error: "This file is empty or too large." };
      // Without a quotation mark or backslash the file cannot leave its place in the request.
      if (type && (file!.includes(34) || file!.includes(92)))
        return { error: "This file could not be read." };
      const input: AiInput = type ? { file: { type, base64: file! } } : { text };
      const { connection: ai, results } = await connection(c, this.need, [hourlyLimit]);
      if (!ai) return { error: "AI reading is not set up yet. Type the details in instead." };
      if (results[0] !== "true")
        return { error: "You have reached the hourly limit for AI reading. Try again later." };
      const extracted = await extractRequirement(ai, input);
      await as(c, this.need, [
        audit("ai_extraction", "training_requirements", null, { model: ai.model }),
      ]);
      return { values: toValues(extracted) };
    },
  },
  "create-requirement": {
    need: ["vendor_enquiry.create"],
    async run(form, c) {
      const parsed = requirementForm.safeParse(Object.fromEntries(form));
      if (!parsed.success) return { error: parsed.error.issues[0].message };
      const { results } = await as(c, this.need, [
        sql`insert into training_requirements (${requirementNames}, intake_source,
              source_status, status_key, created_by, received_month)
            select x.*, ${parsed.data.intake_source}, 'WIP', 'wip', current_user_id(),
              date_trunc('month', now() at time zone 'Asia/Kolkata')::date
            from (${requirementColumns(parsed.data)}) x returning id::text as j`,
      ]);
      return { redirect: `/vendor-enquiry/${results[0]}` };
    },
  },
  "update-requirement": {
    need: ["vendor_enquiry.edit"],
    async run(form, c) {
      const parsed = requirementForm.safeParse(Object.fromEntries(form));
      if (!parsed.success) return { error: parsed.error.issues[0].message };
      const status = z.string().max(30).parse(form.get("status_key"));
      await as(c, this.need, [
        sql`update training_requirements r set (${requirementNames}) =
              (select x.* from (${requirementColumns(parsed.data)}) x), status_key = s.key,
              source_status = case when r.status_key is distinct from s.key then s.label else r.source_status end
            from training_statuses s where r.id = ${target(form)}::uuid and s.key = ${status}`,
      ]);
      return { success: "Requirement saved. The email below is written again." };
    },
  },
  "tidy-comments": {
    need: ["training_feedback.create"],
    async run(form, c) {
      const text = form.get("text") ?? "";
      if (text.length > 60_000) return { error: "This text is too long. Paste it in parts." };
      if (!text.trim()) return { error: "Paste the comments first." };
      const { connection: ai, results } = await connection(c, this.need, [hourlyLimit]);
      if (!ai) return { error: "The AI provider is not set up yet. Edit the lines yourself." };
      if (results[0] !== "true")
        return { error: "You have reached the hourly limit for AI. Try again later." };
      const comments = await organizeComments(ai, text);
      await as(c, this.need, [
        audit("ai_comments", "training_feedback", null, { model: ai.model }),
      ]);
      return comments.length
        ? { comments: comments.map((t) => t.replace(/\s+/g, " ")).join("\n") }
        : {
            error: "This text has only empty answers, such as NA. Write or paste a comment first.",
          };
    },
  },
  /** The database checks the permission, the title and the batch again, and adds all or nothing. */
  "import-comments": {
    need: ["training_feedback.create"],
    async run(form, c) {
      const { results } = await as(c, this.need, [
        value(sql`select import_comments(${target(form)}::uuid, ${form.get("campaign") ?? ""},
          ${form.get("training") ?? ""}, ${form.get("rows") ?? "[]"}::jsonb,
          ${form.get("confirmed") === "true"}::boolean)`),
      ]);
      return { counts: JSON.parse(results[0]) };
    },
  },
  "save-comments": {
    need: ["training_feedback.create"],
    async run(form, c) {
      const version = z.coerce.number().int().min(0).parse(form.get("version"));
      const { results } = await as(c, this.need, [
        value(sql`select save_typed_comments(${target(form)}::uuid, ${form.get("comments") ?? ""},
          ${version}::int)`),
      ]);
      return { version: Number(results[0]) };
    },
  },
  "show-comment": {
    need: ["training_feedback.create"],
    async run(form, c) {
      const shown = form.get("shown") === "true";
      await as(c, this.need, [sql`select show_comment(${target(form)}::uuid, ${shown}::boolean)`]);
      return { done: true };
    },
  },
  /**
   * Asks the AI once about pairs of rows that may be one training, and keeps the answers. The browser
   * says which pairs. The rows themselves are read here, so nobody can put words in them.
   */
  "settle-repeats": {
    need: ["training_reports.view"],
    async run(form, c) {
      const pairs = z
        .array(z.tuple([uuid, uuid]))
        .max(MOST)
        .parse(JSON.parse(form.get("pairs")!));
      const { connection: ai, results } = await connection(c, this.need, [
        value(sql`
          select json_agg(json_build_array(b.id, b.source_sheet, b.source_row, b.course_title, c.name,
            null, a.name, b.location, null, b.trainer_name, b.vendor_name, null, null, b.start_date,
            b.end_date, null, null, b.date_quality, null, null, b.source_status, s.report_column))
          from training_batches b left join account_names a on a.id = b.account_id
          left join training_categories c on c.id = b.category_id
          left join status_mappings m on m.source_status = lower(b.source_status)
          left join training_statuses s on s.key = coalesce(b.status_key, m.status_key)
          where b.id = any(${[...new Set(pairs.flat())]}::uuid[])`),
      ]);
      const rows = new Map(
        ((JSON.parse(results[0]) ?? []) as unknown[][]).map((r) => [
          r[0] as string,
          Object.fromEntries(REPORT_FIELDS.map((f, i) => [f, r[i]])) as ReportRow,
        ]),
      );
      const open = pairs.flatMap(([a, b]): [ReportRow, ReportRow][] => {
        const [x, y] = [rows.get(a), rows.get(b)];
        return x && y && unclearPairs([x, y]).length ? [[x, y]] : [];
      });
      if (!ai || !open.length) return { settled: 0 };
      const keys = open.map(([a, b]) => pairKey(a, b));
      const [, allowed] = await transaction(c.env, [
        enter(c.token, this.need, { system: true }),
        value(sql`select case when exists (select 1 from unnest(${keys}::text[]) k
            where k not in (select pair_key from duplicate_checks))
          then hit_rate_limit('ai:repeats', 5, '1 hour') else false end`),
      ]);
      if (allowed !== "true") return { settled: 0 };
      const same = await findRepeats(ai, open);
      await as(
        c,
        this.need,
        [
          sql`insert into duplicate_checks (pair_key, same)
              select * from unnest(${keys}::text[], ${same}::boolean[]) on conflict (pair_key) do nothing`,
        ],
        true,
      );
      return { settled: open.length };
    },
  },
  /** Making a file is allowed and logged here, before the browser hands it over. */
  "file-made": {
    need: null,
    async run(form, c) {
      const area = z
        .enum(["training_reports", "training_feedback", "trainer_evaluation"])
        .parse(form.get("area"));
      const name = z.string().min(1).max(300).parse(form.get("name"));
      await as(c, FILE_NEEDS[area], [audit("file_made", area, null, { name })]);
      return { done: true };
    },
  },
};

export const FILE_NEEDS = {
  training_reports: ["training_reports.export"],
  training_feedback: ["training_feedback.create"],
  trainer_evaluation: ["trainer_evaluation.create"],
} satisfies Record<string, Need>;

/** The words to show for a failed action. Real faults are passed on. */
export function actionError(cause: unknown): Result {
  if (cause instanceof AiError) return { error: cause.message };
  if (String((cause as { code?: string }).code).startsWith("NX")) throw cause;
  return { error: databaseMessage(cause) };
}
