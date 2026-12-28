# CTaDel NEXUS

Training and vendor operations for the CTaDel team: enquiries, trainer evaluations, feedback and
management reports on one database. A static React app and a small API on Cloudflare Workers, PostgreSQL on Neon. It is made for the
free plans of both.

**Status:** Ready to deploy, not deployed yet. The version on Vercel (branch `master`) stays live until the steps in
[Deployment](docs/deployment.md) are done.

| Guide | For |
| --- | --- |
| [Local development](docs/local-development.md) | Running and testing on your computer |
| [Deployment](docs/deployment.md) | Cloudflare, the database update, going back |
| [Upload Comments](docs/upload-comments.md) | Comments from the feedback automation's Excel report |
| [Free plan report](docs/free-plan-report.md) | Measurements, limits, costs, tests and what is left |
| [Vendor operations](docs/vendor-operations.md) | Requirements and enquiry emails |
| [Evaluations and feedback](docs/evaluations-and-feedback.md) | Forms, reports and the Metrics import |
| [Training reports](docs/training-reports.md) | Monthly and annual reports, report settings, accounts and logos |
| [Administration](docs/administration.md) | Users, roles, the AI provider and the audit log |
| [Backup and recovery](docs/backup-and-recovery.md) | Required on the free plan |
| [Server interface](docs/api.md) | Endpoints, actions and security model |
| Test reports: [Phase 1](docs/test-report-phase-1.md), [Phase 2](docs/test-report-phase-2.md), [Phase 3](docs/test-report-phase-3.md), [Phase 4](docs/test-report-phase-4.md), [Phase 5](docs/test-report-phase-5.md), [Phase 6](docs/test-report-phase-6.md), [Neon](docs/test-report-neon.md) | What was and was not tested |

## Layout

- `src/pages`, `src/components` the screens; `src/client` router, API calls and the background thread
- `src/lib` rules and documents, shared by the browser and the tests: figures, Excel, PowerPoint, Word, PDF, workbook reading
- `src/worker` the API: page data, changes, AI and private templates
- `database/migrations` database, access rules, sign-in and imports
- `templates` the cleared Word and PowerPoint masters, logos and fonts. Packed into the server code, never public
- `scripts` migrations, users, cutover; `tests` database and logic tests, `tests/e2e` browser tests

Never commit `.env` files, workbooks, employee data or generated documents.
