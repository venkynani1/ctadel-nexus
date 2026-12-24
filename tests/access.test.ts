import { afterAll, describe, expect, it } from "vitest";
import type { TransactionSql } from "postgres";
import { databaseUrl } from "@/lib/database-url";
import { ACTIONS, PERMISSION_AREAS } from "@/lib/modules";
import { hashPassword, passwordMatches } from "@/lib/password-hash";
import { addAttendance } from "./attendance-fixture";
import { actAs, actAsOwner, addUser, inTransaction, refused, sql } from "./db";

afterAll(() => sql.end());

describe("schema", () => {
  it("has row-level security on every table", async () => {
    const open = await sql`select relname from pg_class
      where relnamespace = 'nexus'::regnamespace and relkind = 'r' and not relrowsecurity`;
    expect(open).toHaveLength(0);
  });

  it("gives nobody but the app's own role a way in", async () => {
    const open = await sql`
      select p.proname from pg_proc p where pronamespace = 'nexus'::regnamespace
        and (has_function_privilege('public', p.oid, 'execute')
             or (p.prosecdef and not coalesce(p.proconfig::text, '') like '%search_path%'))`;
    expect(open.map((r) => r.proname)).toEqual([]);
    const [secret] = await sql`
      select has_table_privilege('nexus_app', 'nexus.integration_credentials', 'select') as credentials,
             has_table_privilege('nexus_app', 'nexus.rate_limits', 'select') as limits,
             has_table_privilege('nexus_app', 'nexus.passwords', 'select, insert, update, delete') as passwords,
             has_table_privilege('nexus_app', 'nexus.sessions', 'select, insert, update, delete') as sessions,
             has_table_privilege('nexus_app', 'nexus.audit_logs', 'insert, update, delete') as log`;
    expect(secret).toEqual({
      credentials: false,
      limits: false,
      passwords: false,
      sessions: false,
      log: false,
    });
    const views = await sql`select relname from pg_class
      where relnamespace = 'nexus'::regnamespace and relkind = 'v'
        and not coalesce(reloptions::text, '') like '%security_invoker=true%'`;
    expect(views).toHaveLength(0);
  });

  it("has the same permission list as the app", async () => {
    const rows = await sql`select module || '.' || action as p from nexus.permissions`;
    const app = Object.keys(PERMISSION_AREAS).flatMap((m) => ACTIONS.map((a) => `${m}.${a}`));
    expect(rows.map((r) => r.p)).toEqual(expect.arrayContaining(app));
  });
});

describe("permissions", () => {
  it("shows nothing without a signed-in user", () =>
    inTransaction(async (tx) => {
      await addUser(tx, "viewer");
      await tx`insert into vendors (name) values ('Vendor A')`;
      await tx`select set_config('role', 'nexus_app', true)`;
      expect(await tx`select 1 from profiles`).toHaveLength(0);
      expect(await tx`select 1 from vendors`).toHaveLength(0);
    }));

  it("lets a viewer read vendors but not change them", () =>
    inTransaction(async (tx) => {
      const viewer = await addUser(tx, "viewer");
      await tx`insert into vendors (name) values ('Vendor A')`;
      await actAs(tx, viewer);
      expect(await tx`select 1 from vendors where name = 'Vendor A'`).toHaveLength(1);
      expect(await tx`update vendors set notes = 'x' returning id`).toHaveLength(0);
      expect(await refused(tx, (s) => s`insert into vendors (name) values ('B')`)).toMatch(
        /row-level/,
      );
    }));

  it("hides vendor rates and attendance from a viewer", () =>
    inTransaction(async (tx) => {
      const viewer = await addUser(tx, "viewer");
      const admin = await addUser(tx, "admin");
      const [vendor] = await tx`insert into vendors (name) values ('Vendor A') returning id`;
      await tx`insert into vendor_quotations (vendor_id, course_title) values (${vendor.id}, 'Course')`;
      await addAttendance(tx);
      await actAs(tx, viewer);
      expect(await tx`select 1 from vendor_quotations`).toHaveLength(0);
      expect(await tx`select 1 from attendance_records`).toHaveLength(0);
      await actAsOwner(tx);
      await actAs(tx, admin);
      expect((await tx`select 1 from vendor_quotations`).length).toBeGreaterThan(0);
      expect((await tx`select 1 from attendance_records`).length).toBeGreaterThan(0);
    }));

  it("applies a personal exception over the role, in both directions", () =>
    inTransaction(async (tx) => {
      const viewer = await addUser(tx, "viewer");
      await tx`insert into user_permissions (user_id, module, action, granted)
               values (${viewer}, 'vendors', 'create', true), (${viewer}, 'vendors', 'view', false)`;
      await actAs(tx, viewer);
      const [p] = await tx`select has_permission('vendors', 'create') as added,
                                  has_permission('vendors', 'view') as removed,
                                  has_permission('documents', 'view') as untouched`;
      expect(p).toEqual({ added: true, removed: false, untouched: true });
    }));

  it("gives an inactive user nothing, even a Super Admin", () =>
    inTransaction(async (tx) => {
      const boss = await addUser(tx, "super_admin");
      await addUser(tx, "super_admin");
      await tx`update profiles set is_active = false where id = ${boss}`;
      await actAs(tx, boss);
      const [p] = await tx`select has_permission('dashboard', 'view') as ok`;
      expect(p.ok).toBe(false);
    }));

  it("never exposes integration credentials to the app role", () =>
    inTransaction(async (tx) => {
      await actAs(tx, await addUser(tx, "super_admin"));
      expect(await refused(tx, (s) => s`select 1 from integration_credentials`)).toMatch(/denied/);
    }));
});

describe("administration guards", () => {
  it("stops an admin with user rights from promoting anyone to Super Admin", () =>
    inTransaction(async (tx) => {
      const admin = await addUser(tx, "admin");
      const boss = await addUser(tx, "super_admin");
      await tx`insert into user_permissions (user_id, module, action, granted)
               select ${admin}, 'administration', a, true from unnest(array['view','create','edit','manage']) a`;
      await actAs(tx, admin);
      expect(
        await refused(
          tx,
          (s) => s`update profiles set role_key = 'super_admin' where id = ${admin}`,
        ),
      ).toMatch(/Only a Super Admin/);
      expect(
        await refused(tx, (s) => s`update profiles set is_active = false where id = ${boss}`),
      ).toMatch(/Only a Super Admin/);
      expect(
        await refused(
          tx,
          (s) => s`insert into role_permissions (role_key, module, action)
                                   values ('viewer', 'administration', 'manage')`,
        ),
      ).toMatch(/Only a Super Admin|row-level/);
    }));

  it("keeps the last active Super Admin", () =>
    inTransaction(async (tx) => {
      await tx`select set_config('nexus.user_id', '', true)`;
      const last = await addUser(tx, "super_admin");
      await tx`update profiles set role_key = 'viewer' where role_key = 'super_admin' and id <> ${last}`;
      await actAs(tx, last);
      expect(
        await refused(tx, (s) => s`update profiles set role_key = 'admin' where id = ${last}`),
      ).toMatch(/At least one active Super Admin/);
    }));

  it("records who changed a role, and lets nobody edit the log", () =>
    inTransaction(async (tx) => {
      const boss = await addUser(tx, "super_admin");
      const viewer = await addUser(tx, "viewer");
      await actAs(tx, boss);
      await tx`update profiles set role_key = 'admin' where id = ${viewer}`;
      const [entry] = await tx`select actor_id, details from audit_logs
        where entity = 'profiles' and entity_id = ${viewer} and action = 'update'`;
      expect(entry.actor_id).toBe(boss);
      expect(entry.details.role_key).toEqual({ from: "viewer", to: "admin" });
      expect(await refused(tx, (s) => s`delete from audit_logs`)).toBeTruthy();
      expect(await refused(tx, (s) => s`update audit_logs set action = 'x'`)).toBeTruthy();
      await actAsOwner(tx);
      expect(await refused(tx, (s) => s`delete from audit_logs`)).toBeTruthy();
    }));

  it("limits repeated attempts", () =>
    inTransaction(async (tx) => {
      const hit = async () =>
        (await tx`select hit_rate_limit('test:bucket', 2, '15 minutes') as ok`)[0].ok;
      expect([await hit(), await hit(), await hit()]).toEqual([true, true, false]);
    }));
});

describe("passwords and sessions", () => {
  const HASH = "scrypt$1$1$1$c2FsdA$a2V5";
  const signedIn = async (tx: TransactionSql, id: string) => {
    await tx`insert into sessions (token_hash, user_id) values (sha256(${id}::text::bytea), ${id})`;
  };
  const sessions = (tx: TransactionSql, id: string) =>
    tx`select 1 from sessions where user_id = ${id}`;

  it("signs out everywhere when a password changes, and clears the temporary mark", () =>
    inTransaction(async (tx) => {
      const viewer = await addUser(tx, "viewer");
      await signedIn(tx, viewer);
      await actAs(tx, viewer);
      await tx`select set_password(${viewer}, ${HASH})`;
      await actAsOwner(tx);
      expect(await sessions(tx, viewer)).toHaveLength(0);
      const [p] = await tx`select must_change_password as m from profiles where id = ${viewer}`;
      expect(p.m).toBe(false);
    }));

  it("lets only the right people set someone else's password", () =>
    inTransaction(async (tx) => {
      const boss = await addUser(tx, "super_admin");
      const admin = await addUser(tx, "admin");
      const viewer = await addUser(tx, "viewer");
      const set = (id: string) => (s: TransactionSql) => s`select set_password(${id}, ${HASH})`;
      await actAs(tx, admin);
      expect(await refused(tx, set(viewer))).toMatch(/do not have permission/);
      await actAsOwner(tx);
      await tx`insert into user_permissions values (${admin}, 'administration', 'edit', true)`;
      await actAs(tx, admin);
      expect(await refused(tx, set(boss))).toMatch(/do not have permission/);
      await set(viewer)(tx);
      await actAsOwner(tx);
      const [p] = await tx`select must_change_password as m from profiles where id = ${viewer}`;
      expect(p.m).toBe(true);
      await tx`select set_config('nexus.user_id', '', true), set_config('role', 'nexus_app', true)`;
      expect(await refused(tx, set(viewer))).toMatch(/do not have permission/);
    }));

  it("signs someone out at once when they are made inactive", () =>
    inTransaction(async (tx) => {
      const boss = await addUser(tx, "super_admin");
      const viewer = await addUser(tx, "viewer");
      await signedIn(tx, viewer);
      await actAs(tx, boss);
      await tx`update profiles set is_active = false where id = ${viewer}`;
      await actAsOwner(tx);
      expect(await sessions(tx, viewer)).toHaveLength(0);
    }));
});

describe("password hashing", () => {
  it("accepts only the right password, and salts every hash", async () => {
    const [a, b] = await Promise.all([
      hashPassword("correct horse 1"),
      hashPassword("correct horse 1"),
    ]);
    expect(a).not.toBe(b);
    expect(await passwordMatches("correct horse 1", a)).toBe(true);
    expect(await passwordMatches("correct horse 2", a)).toBe(false);
    expect(await passwordMatches("anything", undefined)).toBe(false);
  });

  it("checks the database's certificate unless it runs on this computer", () => {
    expect(databaseUrl("postgresql://u:p@ep-x-pooler.neon.tech/db?sslmode=require")).toContain(
      "sslmode=verify-full",
    );
    expect(databaseUrl("postgres://u:p@localhost:5432/db")).not.toContain("sslmode");
  });
});
