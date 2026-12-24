# Local development

You need Node.js 22 or later and a PostgreSQL 16 or later database **that is not the live one**, on your computer or in a
separate Neon project. Its user must be allowed to create roles and bypass row-level security, as Neon's default user is.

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

The vendor and document tests use a stand-in AI server, so they need no key and cost nothing. Start it and point the app at it:

    node tests/e2e/fake-ai.mjs
    ANTHROPIC_BASE_URL=http://localhost:9100 npm start

The integration tests use a stand-in Microsoft in the same way:

    node tests/e2e/fake-microsoft.mjs
    MICROSOFT_LOGIN_URL=http://localhost:9200 MICROSOFT_GRAPH_URL=http://localhost:9200/v1.0 \
      CRON_SECRET=test-cron-secret npm start

Never set `ANTHROPIC_BASE_URL` or the two `MICROSOFT_` addresses on the live app. Sign-in is limited to 8 tries in 15 minutes, so repeated
runs need `delete from nexus.rate_limits` on the test database.

## Changing the Word masters

`templates/*.docx` are the team's original forms with the sample details replaced by `{{markers}}`. Edit a copy in
Word, keep every marker in one piece, and run `npm test`. The feedback PDF is drawn from measured positions
in `src/lib/documents/feedback.ts`, so a layout change to that form needs the same change there. The fonts are
Carlito and Liberation Sans (SIL Open Font License), cut down to Latin, Greek and Cyrillic.

## Changing the database

Add a new numbered file to `database/migrations`; never edit one that has been applied. Every new
table needs row-level security: a test fails if one is missing.
