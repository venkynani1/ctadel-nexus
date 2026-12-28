// Adds the first users, each with a temporary password of their own. Usage: npm run db:users
// Reads users.json, which Git ignores: [{ "fullName": "…", "email": "…", "role": "admin" }]
// Safe to run again: people who already have an account are left exactly as they are.
import { readFileSync } from "node:fs";
import { z } from "zod";
import { temporaryPassword } from "../src/lib/password";
import { hashPassword } from "./password-hash";
import { connect } from "./setup";

const people = z
  .array(
    z.object({
      fullName: z.string().trim().min(1).max(120),
      email: z
        .email()
        .max(254)
        .transform((v) => v.toLowerCase()),
      role: z.enum(["super_admin", "admin", "viewer"]),
    }),
  )
  .min(1);

const { DATABASE_URL } = process.env;
if (!DATABASE_URL) throw new Error("Set DATABASE_URL first. See .env.example.");
const list = people.parse(JSON.parse(readFileSync(process.argv[2] ?? "users.json", "utf8")));
const sql = connect(DATABASE_URL);
try {
  for (const { fullName, email, role } of list) {
    const password = temporaryPassword();
    const hash = await hashPassword(password);
    const existing = await sql.begin(async (tx) => {
      const [added] = await tx`
        insert into nexus.profiles (email, full_name, role_key) values (${email}, ${fullName}, ${role})
        on conflict (lower(email)) do nothing returning id`;
      if (added) {
        await tx`insert into nexus.passwords (user_id, hash) values (${added.id}, ${hash})`;
        return null;
      }
      return (
        await tx`select role_key, is_active from nexus.profiles where lower(email) = ${email}`
      )[0];
    });
    if (!existing) console.log(`Added ${email} (${role}). Temporary password: ${password}`);
    else
      console.log(
        `${email} already has an account (${existing.role_key}, ${existing.is_active ? "active" : "inactive"}). Nothing changed.${existing.role_key === role ? "" : ` Asked for ${role}: change it under Administration.`}`,
      );
  }
  console.log("Give each person their password privately. They are not shown again.");
} finally {
  await sql.end();
}
