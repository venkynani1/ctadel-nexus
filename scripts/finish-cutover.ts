// Run once, when the Vercel version is no longer needed. Usage: npm run db:finish-cutover -- --yes
// Afterwards the database holds nothing that could be sent to sign in, and the Vercel version
// refuses every password. Nobody has to change theirs.
import { connect } from "./setup";

const { DATABASE_URL } = process.env;
if (!DATABASE_URL) throw new Error("Set DATABASE_URL first. See .env.example.");
if (!process.argv.includes("--yes")) {
  console.error("This ends sign-ins on the Vercel version for good. Add -- --yes to go on.");
  process.exit(1);
}
const sql = connect(DATABASE_URL);
try {
  const [{ n }] = await sql`select nexus.seal_passwords() as n`;
  console.log(`Done for ${n} accounts.`);
} finally {
  await sql.end();
}
