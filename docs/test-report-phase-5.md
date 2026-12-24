# Phase 5 test report, 24 December 2026

Run on a local PostgreSQL 16 database, Supabase's own sign-in server and a production build. **Microsoft was a stand-in
server**, written from Microsoft's documentation (`tests/e2e/fake-microsoft.mjs`). No real Microsoft account was available.

| Check | Result |
| --- | --- |
| Type check, lint, production build | Pass |
| Known vulnerabilities in runtime packages (`npm audit`) | None |
| Database and logic tests | 87 of 87 pass |
| Browser tests in Chrome | 27 of 27 pass: 9 new, 18 of the earlier phases |
| All database migrations on an empty database | Pass |

| Test from the brief | Result against the stand-in |
| --- | --- |
| Microsoft authentication | Pass, including a cancelled, forged and foreign sign-in and a wrong secret |
| SharePoint upload | Pass; the file that arrived is identical. Browse, download and earlier versions too |
| OneDrive upload | Pass; the file that arrived is identical. It has its own sign-in and permission |
| Forms response retrieval | Pass through a SharePoint list: map, link, leave out, report |
| Token refresh | Pass; the refresh token is replaced each time |
| Connection failure handling | Pass: expired sign-in, locked file, busy service, wrong workbook |
| Manual and daily synchronization | Pass; the daily address refuses a missing or wrong secret |

Both real workbooks also went through the SharePoint route: chosen, compared and recognized as Metrics and Requirement Status.
A changed file opened a preview, and nothing was imported before a person confirmed. The new pages fit a phone screen.

## Not tested: needs your real Microsoft account

- Signing in to your organization, its consent rules and the `Sites.Selected` approval.
- Finding a site by its address with `Sites.Selected`. The site ID is the fallback.
- Real uploads, versions and lists, and the Power Automate flow.
- The daily run on Vercel, which does not exist yet.
