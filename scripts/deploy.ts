// Runs at the end of a Vercel production build: updates the database, and on the very first
// deployment adds the first Super Admin from the FIRST_ADMIN_ variables.
import { z } from "zod";
import { newPassword } from "../src/lib/password";
import { addSuperAdmin, connect, hasSuperAdmin, migrate } from "./setup";

const firstAdmin = z.object({
  fullName: z.string("is missing").trim().min(1, "is missing").max(120),
  email: z.string("is missing").trim().toLowerCase().pipe(z.email("is not a valid email").max(254)),
  password: z.string("is missing").pipe(newPassword),
});
const NAMES = {
  fullName: "FIRST_ADMIN_NAME",
  email: "FIRST_ADMIN_EMAIL",
  password: "FIRST_ADMIN_PASSWORD",
} as const;

async function deploy() {
  if (process.env.VERCEL_ENV !== "production") {
    console.log("Not a production deployment, so the database is left alone.");
    return;
  }
  // Changes to tables need a direct connection. The app itself uses the pooled one.
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!url)
    throw new Error("No database is connected. In Vercel, open Storage and connect Neon first.");
  const sql = connect(url);
  try {
    await migrate(sql);
    if (await hasSuperAdmin(sql)) return;
    const person = firstAdmin.safeParse({
      fullName: process.env.FIRST_ADMIN_NAME,
      email: process.env.FIRST_ADMIN_EMAIL,
      password: process.env.FIRST_ADMIN_PASSWORD,
    });
    if (!person.success) {
      const problems = person.error.issues.map(
        (i) => `${NAMES[i.path[0] as keyof typeof NAMES]}: ${i.message}`,
      );
      throw new Error(
        `The first Super Admin could not be added.\n${problems.join("\n")}\n` +
          "Correct these environment variables in Vercel and deploy again.",
      );
    }
    await addSuperAdmin(sql, person.data);
    console.log("The first Super Admin was added. Sign in, choose a new password, and then");
    console.log("delete the three FIRST_ADMIN_ variables in Vercel.");
  } finally {
    await sql.end();
  }
}

deploy().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
