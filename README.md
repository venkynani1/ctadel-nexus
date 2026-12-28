# CTaDel NEXUS

Training and vendor operations for the CTaDel team: enquiries, trainer evaluations, feedback and
management reports on one database. Next.js on Vercel, PostgreSQL on Neon.

**Status:** Live on Vercel and Neon since 24 December 2026. The vendor database, AI assistant, Microsoft connections and
document storage were removed the same day at the team's request. The test reports of the phases describe them as they were.

| Guide | For |
| --- | --- |
| [Local development](docs/local-development.md) | Running and testing on your computer |
| [Deployment](docs/deployment.md) | Neon and Vercel, first Super Admin |
| [Deployment on Cloudflare](docs/deployment-cloudflare.md) | Running the app on Cloudflare Workers |
| [Vendor operations](docs/vendor-operations.md) | Requirements and enquiry emails |
| [Evaluations and feedback](docs/evaluations-and-feedback.md) | Forms, reports and the Metrics import |
| [Training reports](docs/training-reports.md) | Monthly and annual reports, report settings, accounts and logos |
| [Administration](docs/administration.md) | Users, roles, the AI provider and the audit log |
| [Backup and recovery](docs/backup-and-recovery.md) | Required on the free plan |
| [Server interface](docs/api.md) | Endpoints, actions and security model |
| Test reports: [Phase 1](docs/test-report-phase-1.md), [Phase 2](docs/test-report-phase-2.md), [Phase 3](docs/test-report-phase-3.md), [Phase 4](docs/test-report-phase-4.md), [Phase 5](docs/test-report-phase-5.md), [Phase 6](docs/test-report-phase-6.md), [Neon](docs/test-report-neon.md) | What was and was not tested |

## Layout

- `database/migrations` database, access rules and audit triggers
- `src/lib` database access, permissions, dashboard figures
- `templates` the cleared Word masters, logo and fonts
- `src/lib/documents` Word, PDF, Excel and PowerPoint files
- `src/lib/ai` AI provider settings, requirement reading, tidying comments and finding repeated rows
- `src/app/(app)` signed-in pages
- `scripts` migrations and the first Super Admin
- `tests` database and logic tests, `tests/e2e` browser tests

Never commit `.env` files, workbooks, employee data or generated documents.
