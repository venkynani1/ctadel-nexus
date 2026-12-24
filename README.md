# CTaDel NEXUS

Training and vendor operations for the CTaDel team: enquiries, trainer evaluations, feedback and
management reports on one database. Next.js on Vercel, PostgreSQL and sign-in on Supabase.

**Status:** Phases 1 to 5 of 6. Sign-in, users, permissions, the audit log and the dashboard work. So do the vendor
database, requirement intake, enquiry emails, trainer evaluation forms, feedback reports, both workbook imports, and the
monthly and annual reports in Excel and PowerPoint, and the connections to SharePoint, OneDrive and Microsoft Forms. The other menu items say which phase brings
them. The app is not deployed yet.

| Guide | For |
| --- | --- |
| [Local development](docs/local-development.md) | Running and testing on your computer |
| [Deployment](docs/deployment.md) | Supabase and Vercel, first Super Admin |
| [Vendor operations](docs/vendor-operations.md) | Vendors, requirements and enquiry emails |
| [Evaluations and feedback](docs/evaluations-and-feedback.md) | Forms, reports and the Metrics import |
| [Training reports](docs/training-reports.md) | Monthly and annual reports, report settings, accounts and logos |
| [Administration](docs/administration.md) | Users, roles, exceptions and the AI provider |
| [Connecting Microsoft](docs/microsoft-setup.md) | SharePoint, OneDrive, Forms and synchronization |
| [Backup and recovery](docs/backup-and-recovery.md) | Required on the free plan |
| [Server interface](docs/api.md) | Endpoints, actions and security model |
| Test reports: [Phase 1](docs/test-report-phase-1.md), [Phase 2](docs/test-report-phase-2.md), [Phase 3](docs/test-report-phase-3.md), [Phase 4](docs/test-report-phase-4.md), [Phase 5](docs/test-report-phase-5.md) | What was and was not tested |

## Layout

- `supabase/migrations` database, access rules and audit triggers
- `src/lib` database access, permissions, dashboard figures
- `templates` the cleared Word masters, logo and fonts
- `src/lib/documents` Word and PDF generation, file storage
- `src/lib/ai` AI provider settings and requirement reading
- `src/lib/microsoft` Microsoft sign-in, files, Forms responses and synchronization
- `src/app/(app)` signed-in pages
- `scripts` migrations and the first Super Admin
- `tests` database and logic tests, `tests/e2e` browser tests

Never commit `.env` files, workbooks, employee data or generated documents.
