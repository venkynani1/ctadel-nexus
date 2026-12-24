# Phase 1 test report, 24 December 2026

Run on a local PostgreSQL 16 database and Supabase's own sign-in server (v2.200.0), with a production build.

| Check | Result |
| --- | --- |
| Type check, lint, production build | Pass |
| Known vulnerabilities in runtime packages (`npm audit`) | None |
| Database and logic tests | 22 of 22 pass |
| Browser tests in Chrome | 3 of 3 pass |
| Keys or connection strings in browser files | None found |
| Backup, restore into an empty database, compare counts | Matches |

The automated tests cover:

- Signed-out visitors reach only the sign-in page.
- A temporary password must be replaced before anything opens.
- Viewers cannot open or change what their role excludes, even with direct links or direct database access.
- Personal exceptions work in both directions, and deactivating someone takes effect on their next click.
- Only a Super Admin can change permissions or another Super Admin, and the last one cannot be removed.
- The audit log records who changed what and refuses edits.
- A training counts in every month it was active in, and doubtful dates stay out of the charts.

Checked by hand: page layout at desktop width, the dashboard at phone width, charts with temporary sample rows (removed afterwards), and
password reset.

## Not tested yet

- The live Vercel and Supabase projects, which do not exist yet.
- Browsers other than Chrome, screen readers, and many people using it at once.
- Real training data, which arrives with the import.
