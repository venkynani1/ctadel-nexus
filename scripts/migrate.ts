// Usage: npm run db:migrate
import { connect, migrate } from "./setup";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set. See .env.example.");

const sql = connect(url);
try {
  await migrate(sql);
} finally {
  await sql.end();
}
