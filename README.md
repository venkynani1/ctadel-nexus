# CTaDel NEXUS

Training and vendor operations for the CTaDel team: enquiries, trainer evaluations, feedback and
management reports on one database. Next.js on Vercel, PostgreSQL and sign-in on Supabase.

**Status:** Phases 1 and 2 of 6. Sign-in, users, permissions, the audit log and the dashboard work, and so do the
vendor database, requirement intake and enquiry emails. The other menu items say which phase brings
them. No training data is loaded yet, and the app is not deployed yet.

| Guide | For |
| --- | --- |
| [Local development](docs/local-development.md) | Running and testing on your computer |
| [Deployment](docs/deployment.md) | Supabase and Vercel, first Super Admin |
| [Vendor operations](docs/vendor-operations.md) | Vendors, requirements and enquiry emails |
| [Administration](docs/administration.md) | Users, roles, exceptions and the AI provider |
| [Backup and recovery](docs/backup-and-recovery.md) | Required on the free plan |
| [Server interface](docs/api.md) | Endpoints, actions and security model |
| Test reports: [Phase 1](docs/test-report-phase-1.md), [Phase 2](docs/test-report-phase-2.md) | What was and was not tested |

## Layout

- `supabase/migrations` database, access rules and audit triggers
- `src/lib` database access, permissions, dashboard figures
- `src/lib/ai` AI provider settings and requirement reading
- `src/app/(app)` signed-in pages
- `scripts` migrations and the first Super Admin
- `tests` database and logic tests, `tests/e2e` browser tests

Never commit `.env` files, workbooks, employee data or generated documents.
