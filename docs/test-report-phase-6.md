# Phase 6 test report, 24 December 2026

Run on a local PostgreSQL 16 database, Supabase's own sign-in server and a production build. **The AI and Microsoft were stand-in
servers.** The app is not deployed.

| Check | Result |
| --- | --- |
| Type check, lint, production build | Pass |
| Known vulnerabilities in runtime packages (`npm audit`) | None |
| Database and logic tests | 100 of 100 pass |
| Browser tests in Chrome, all phases | 29 of 29 pass |
| All migrations on an empty database, also with a database user that is not a superuser | Pass |
| Backup and restore as documented, then signing in to the restored copy | Pass |
| New pages on a phone-sized screen | Fit, no sideways scrolling |

## What was tested

| Part | Result |
| --- | --- |
| Document Repository | Search, filters, preview, download, upload, archive and restore. People see only the kinds they may see. |
| Attendance | Your real Metrics workbook has 95 lists. 91 match exactly one training, and in all 91 the people and the "Yes" marks equal Nominated and Attended on the main sheet. The other 4 are kept and shown as not linked. |
| AI Assistant | Looks up records with the person's own permissions. An answer with a figure that is not in the records is refused. |
| Audit log | Filters, record names, Excel export, and one entry for each import. |
| Security | Every action checks permission on the server, and the database checks again. No key reaches the browser. Saved keys are encrypted. |

## Speed

Measured on a scratch copy with 6,008 trainings, 20,069 documents and 203,720 log entries, far more than the team has now.

| Page | Before | After |
| --- | --- | --- |
| Dashboard | 714 ms | 383 ms |
| Document Repository | 776 ms | 243 ms |
| Audit log text search | 3,268 ms | 818 ms |

Every other page took 60 to 220 ms. With the real workbooks, a preview takes under 1 second and an import 1 to 2 seconds. For that
reason documents and imports run directly, without a separate background service. Times on Vercel will differ.

## Not tested

| What | When it can be checked |
| --- | --- |
| Vercel, the live Supabase project and the daily run | At go-live |
| A real AI provider, including how well it understands questions, screenshots and emails | When a key is entered |
| A real Microsoft account, SharePoint, OneDrive, Forms and Power Automate | After the app registration |
| Generated Word, Excel and PowerPoint files in Microsoft Office | Now, by opening the samples |
| Browsers other than Chrome | Now or at go-live |

## Known limits

- The assistant only looks things up. It cannot change records, and it does not remember earlier visits.
- Word, Excel and PowerPoint files are downloaded, not previewed. PDF and pictures open in the browser.
- The feedback PDF is drawn from the same positions as the Word form, not converted by Word.
- The free plans make no backups and can pause the database. See [Deployment](deployment.md).
