# CTaDel NEXUS

Training and vendor operations for the CTaDel team: enquiries, trainer evaluations, feedback and
management reports on one database. Next.js on Vercel, PostgreSQL and sign-in on Supabase.

**Status:** Phase 1 of 6, foundation. Sign-in, users, roles and permissions, audit log, dashboard and
navigation work. The other menu items say which phase brings them. No training data is loaded yet.

| Guide | For |
| --- | --- |
| [Local development](docs/local-development.md) | Running and testing on your computer |
| [Deployment](docs/deployment.md) | Supabase and Vercel, first Super Admin |
| [Administration](docs/administration.md) | Users, roles and exceptions |
| [Backup and recovery](docs/backup-and-recovery.md) | Required on the free plan |
| [Server interface](docs/api.md) | Endpoints, actions and security model |
| [Phase 1 test report](docs/test-report-phase-1.md) | What was and was not tested |

## Layout

- `supabase/migrations` database, access rules and audit triggers
- `src/lib` database access, permissions, dashboard figures
- `src/app/(app)` signed-in pages
- `scripts` migrations and the first Super Admin
- `tests` database and logic tests, `tests/e2e` browser tests

Never commit `.env` files, workbooks, employee data or generated documents.
