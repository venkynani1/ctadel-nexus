# Working on this repository

- The Worker (`src/worker`) must stay far below 10 ms of processor time for each request, the limit of Cloudflare's free
  plan. Heavy work belongs in the browser's background thread (`src/client/heavy.ts`) or in PostgreSQL.
- Only `src/worker` may read private files or secrets. Nothing from `templates` may reach `public` or the client bundle.
- Every request starts with `enter()`: it checks the session and permission and turns on row-level security.
- Never edit a migration that has been applied. Every new table needs row-level security.
- `src/lib/reports/figures.ts` and `repeats.ts` are the only place where report rules live.
