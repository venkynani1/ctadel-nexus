import { createHash } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { deriveKey, hashPassword as inBrowser } from "@/client/password-key";
import { hashPassword as inNode } from "../scripts/password-hash";
import { actAs, actAsOwner, addUser, inTransaction, refused, sql } from "./db";

afterAll(() => sql.end());
type Tx = Parameters<Parameters<typeof inTransaction>[0]>[0];
const kdf = (hash: string) => hash.split("$").slice(0, 5).join("$");
const token = (n: number) => createHash("sha256").update(String(n)).digest();

const signIn = async (tx: Tx, email: string, key: string, t: Buffer, ip = "9.9.9.9") =>
  (
    await tx`select nexus.sign_in(${email}, ${ip}, decode(${key}, 'hex'), ${t}, ${Buffer.alloc(0)}) as r`
  )[0].r;
const enter = async (tx: Tx, t: Buffer, need: string[] | null = null, temporary = false) => {
  const [r] = await tx`select nexus.enter(${t}, ${need}::text[], false, ${temporary}) as r`;
  await actAsOwner(tx);
  return r.r;
};

describe("signing in", () => {
  it("gives the same key in the browser as the server made before", async () => {
    const hash = await inNode("correct horse 1");
    const key = Buffer.from(hash.split("$")[5], "base64url").toString("hex");
    expect(await deriveKey("correct horse 1", kdf(hash))).toBe(key);
    expect(await deriveKey("correct horse 2", kdf(hash))).not.toBe(key);
    await expect(deriveKey("x", "scrypt$1024$8$1$AAAAAAAAAAAAAAAAAAAAAA")).rejects.toThrow();
  });

  it("works with a password saved by the earlier version, and refuses the wrong one", () =>
    inTransaction(async (tx) => {
      const id = await addUser(tx, "viewer");
      const email = `${id}@example.test`;
      await tx`insert into passwords (user_id, hash) values (${id}, ${await inNode("old-password-1")})`;
      const [{ kdf: k }] = await tx`select kdf from passwords where user_id = ${id}`;
      expect(await signIn(tx, email, await deriveKey("wrong", k), token(1))).toHaveProperty(
        "error",
      );
      const key = await deriveKey("old-password-1", k);
      // The first sign-in leads to a new password, and the server refuses everything else until then.
      expect(await signIn(tx, email.toUpperCase(), key, token(2))).toEqual({
        redirect: "/change-password",
      });
      expect(await refused(tx, (s) => enter(s, token(2)))).toMatch(/temporary password/);
      expect((await enter(tx, token(2), null, true)).mustChangePassword).toBe(true);

      await actAs(tx, id);
      const hash = await inBrowser("a-new-password-2");
      const [{ r }] =
        await tx`select change_password(decode(${key}, 'hex'), ${hash}, ${token(3)}) as r`;
      expect(r).toEqual({ redirect: "/dashboard" });
      await actAsOwner(tx);
      expect(await refused(tx, (s) => enter(s, token(2)))).toMatch(/Sign in/);
      expect((await enter(tx, token(3))).email).toBe(email);
      expect(await signIn(tx, email, key, token(4))).toHaveProperty("error");
    }));

  it("limits attempts, for one account and for one address", () =>
    inTransaction(async (tx) => {
      const id = await addUser(tx, "viewer");
      await tx`insert into passwords (user_id, hash) values (${id}, ${await inNode("old-password-1")})`;
      const bad = "0".repeat(64);
      const email = `${id}@example.test`;
      for (let i = 0; i < 8; i++)
        expect((await signIn(tx, email, bad, token(i), "8.8.8.8")).error).toMatch(/not correct/);
      expect((await signIn(tx, email, bad, token(9), "8.8.8.8")).error).toMatch(/Too many/);
      for (let i = 0; i < 50; i++) await signIn(tx, `x${i}@example.test`, bad, token(i), "7.7.7.7");
      expect((await signIn(tx, "y@example.test", bad, token(1), "7.7.7.7")).error).toMatch(
        /Too many/,
      );
    }));

  it("refuses weaker settings, whoever asks", () =>
    inTransaction(async (tx) => {
      const id = await addUser(tx, "viewer");
      const good = await inNode("old-password-1");
      for (const bad of [
        good.replace("$32768$", "$1024$"),
        good.replace("$8$3$", "$8$1$"),
        good.slice(0, -20),
      ])
        expect(
          await refused(tx, (s) => s`insert into passwords (user_id, hash) values (${id}, ${bad})`),
        ).toMatch(/could not be saved/);
    }));

  it("checks the permission, the age of the session and that the person is active", () =>
    inTransaction(async (tx) => {
      const id = await addUser(tx, "viewer");
      await tx`update profiles set must_change_password = false where id = ${id}`;
      await tx`insert into sessions (token_hash, user_id) values (${token(1)}, ${id})`;
      expect((await enter(tx, token(1), ["dashboard.view"])).permissions).toContain(
        "dashboard.view",
      );
      expect(await refused(tx, (s) => enter(s, token(1), ["administration.view"]))).toBe(
        "No access",
      );
      expect(await refused(tx, (s) => enter(s, Buffer.alloc(0)))).toMatch(/Sign in/);
      await tx`update sessions set last_seen_at = now() - interval '8 days' where token_hash = ${token(1)}`;
      expect(await refused(tx, (s) => enter(s, token(1)))).toMatch(/Sign in/);
      await tx`update sessions set last_seen_at = now(), created_at = now() - interval '31 days'
               where token_hash = ${token(1)}`;
      expect(await refused(tx, (s) => enter(s, token(1)))).toMatch(/Sign in/);
    }));

  it("runs the rest of a request without the server's own rights", () =>
    inTransaction(async (tx) => {
      const id = await addUser(tx, "super_admin");
      await tx`update profiles set must_change_password = false where id = ${id}`;
      await tx`insert into sessions (token_hash, user_id) values (${token(1)}, ${id})`;
      await tx`select nexus.enter(${token(1)}, null, false, false)`;
      expect((await tx`select current_user as u`)[0].u).toBe("nexus_app");
      for (const secret of ["passwords", "sessions", "integration_credentials", "security_state"])
        expect(await refused(tx, (s) => s`select * from ${s(secret)}`), secret).toMatch(/denied/);
      expect(await refused(tx, (s) => s`select seal_passwords()`)).toMatch(/denied/);
      expect(
        await refused(tx, (s) => s`select nexus.enter(${token(1)}, null, true, false)`),
      ).toMatch(/denied/);
    }));

  it("signs a person out everywhere, only for people who manage users", () =>
    inTransaction(async (tx) => {
      const [boss, viewer] = [await addUser(tx, "super_admin"), await addUser(tx, "viewer")];
      await tx`insert into sessions (token_hash, user_id) values (${token(1)}, ${viewer}), (${token(2)}, ${boss})`;
      await actAs(tx, viewer);
      expect(await tx`select * from user_sessions(${boss})`).toHaveLength(0);
      expect(await refused(tx, (s) => s`select revoke_sessions(${boss})`)).toMatch(/permission/);
      await actAs(tx, boss);
      expect(await tx`select * from user_sessions(${viewer})`).toHaveLength(1);
      expect((await tx`select revoke_sessions(${viewer}) as n`)[0].n).toBe(1);
      expect(await tx`select * from user_sessions(${viewer})`).toHaveLength(0);
    }));

  it("keeps nothing that signs in once the earlier version is switched off", () =>
    inTransaction(async (tx) => {
      const id = await addUser(tx, "viewer");
      const hash = await inNode("old-password-1");
      await tx`insert into passwords (user_id, hash) values (${id}, ${hash})`;
      await tx`select seal_passwords()`;
      const read = async () => (await tx`select hash, kdf from passwords where user_id = ${id}`)[0];
      expect((await read()).hash).toBe(`${kdf(hash)}$${"A".repeat(43)}`);
      const key = await deriveKey("old-password-1", (await read()).kdf);
      expect(await signIn(tx, `${id}@example.test`, key, token(1))).toHaveProperty("redirect");
      await tx`update passwords set hash = ${await inNode("another-one-22")} where user_id = ${id}`;
      expect((await read()).hash.endsWith("A".repeat(43))).toBe(true);
    }));
});
