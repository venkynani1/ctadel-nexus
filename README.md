# CTaDel NEXUS

Training and vendor operations for the CTaDel team: enquiries, trainer evaluations, feedback and
management reports on one database. Next.js on Vercel, PostgreSQL on Neon.

**Status:** All six phases are built and tested on a local copy. The app is not deployed yet. Real AI and Microsoft accounts,
Vercel and Neon have not been tried. The [Phase 6](docs/test-report-phase-6.md) and [Neon](docs/test-report-neon.md) test reports list what is left to check.

| Guide | For |
| --- | --- |
| [Local development](docs/local-development.md) | Running and testing on your computer |
| [Deployment](docs/deployment.md) | Neon and Vercel, first Super Admin |
| [Vendor operations](docs/vendor-operations.md) | Vendors, requirements and enquiry emails |
| [Evaluations and feedback](docs/evaluations-and-feedback.md) | Forms, reports and the Metrics import |
| [Training reports](docs/training-reports.md) | Monthly and annual reports, report settings, accounts and logos |
| [Administration](docs/administration.md) | Users, roles, the AI provider, the assistant and the audit log |
| [Connecting Microsoft](docs/microsoft-setup.md) | SharePoint, OneDrive, Forms and synchronization |
| [Backup and recovery](docs/backup-and-recovery.md) | Required on the free plan |
| [Server interface](docs/api.md) | Endpoints, actions and security model |
| Test reports: [Phase 1](docs/test-report-phase-1.md), [Phase 2](docs/test-report-phase-2.md), [Phase 3](docs/test-report-phase-3.md), [Phase 4](docs/test-report-phase-4.md), [Phase 5](docs/test-report-phase-5.md), [Phase 6](docs/test-report-phase-6.md), [Neon](docs/test-report-neon.md) | What was and was not tested |

## Layout

- `database/migrations` database, access rules and audit triggers
- `src/lib` database access, permissions, dashboard figures
- `templates` the cleared Word masters, logo and fonts
- `src/lib/documents` Word and PDF generation, file storage
- `src/lib/ai` AI provider settings, requirement reading and the assistant
- `src/lib/microsoft` Microsoft sign-in, files, Forms responses and synchronization
- `src/app/(app)` signed-in pages
- `scripts` migrations and the first Super Admin
- `tests` database and logic tests, `tests/e2e` browser tests

Never commit `.env` files, workbooks, employee data or generated documents.
