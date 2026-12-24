# Local development

You need Node.js 22 or later and a Supabase project **that is not the live one**. The
[Supabase CLI](https://supabase.com/docs/guides/local-development) (`supabase start`, needs Docker) gives
you one on your computer.

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill it in. Set `APP_URL=http://localhost:3000`.
3. `npm run db:migrate`
4. `npm run create-admin -- "Your Name" you@example.com` prints a temporary password.
5. `npm run dev` and open http://localhost:3000.

## Checks

| Command | What it does |
| --- | --- |
| `npm run typecheck`, `npm run lint`, `npm run build` | Static checks |
| `npm test` | Logic and database tests. Each database test is rolled back. |
| `npm run test:e2e` | Browser tests. They create users, so never aim them at the live app. |

The browser tests need the app running, plus `E2E_ADMIN_EMAIL` and `E2E_ADMIN_PASSWORD` for a Super Admin
who has already replaced the temporary password. The third test expects that person to be the only
active Super Admin. Set `CHROME_PATH` to use an installed Chrome, or run `npx playwright install chromium`.

## Changing the database

Add a new numbered file to `supabase/migrations`; never edit one that has been applied. Every new
table needs row-level security: a test fails if one is missing.
