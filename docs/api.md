# Server interface

There is no public API. `GET /api/health` reports whether the database answers and needs no sign-in.

Everything is under `/api` and answers only this app. `src/worker/pages.ts` holds the data of each page with the permission it needs,
`src/worker/actions.ts` every change.

| Address | Permission |
| --- | --- |
| `GET page/{name}` | The one of that page |
| `GET report-data` (rows behind the figures) | `dashboard.view` or `training_reports.view` |
| `GET participation`, `GET report-logos` | `training_reports.export` |
| `GET template?name=` (private master files) | The permission to make that file |
| `GET logo?id=` | `master_data.view` or `training_reports.export` |
| `GET workbook?id=` (an original workbook, in pieces) | `master_data.export` or `manage` |
| `GET audit-export` | `administration.export` |
| `POST sign-in-settings`, `sign-in`, `sign-out` | None; 8 tries per person and 50 per address in 15 minutes |
| `POST password-settings`, `change-password`, `do/save-name` | Signed in, own account only |
| `POST upload`, `logo` | `master_data.manage` |
| `POST do/{action}` | The one of that action |

## Security model

1. The first statement of every request, `nexus.enter()`, finds the session, checks the permission and switches to the restricted
   role `nexus_app`. If it refuses, the whole transaction ends and nothing after it runs.
2. Row-level security applies the same permissions again, so a missed check still returns nothing.
3. Changes need the header `x-nexus`, which other sites cannot send, and cookies are `HttpOnly`, `SameSite=Lax` and `Secure`.
4. Workbooks are read in the browser, but the database checks every value, works out the fingerprints and the comparison
   itself, compares again on confirmation, and saves in one transaction. It keeps the original file.
5. A feedback report is read in the browser too. Only the chosen comments are sent, and no file. See
   [Upload Comments](upload-comments.md).
6. Private templates and logos are part of the server code and need a permission. None of them is a public file.

**Passwords.** The browser runs scrypt (N=32768, r=8, p=3, as before) and sends its result over HTTPS, never the password. The
database keeps the salt and a SHA-256 of that result, so a stolen copy is as slow to attack as before. Before the cutover in
[Deployment](deployment.md) it also keeps what the Vercel version needs. The rule for new passwords (12 characters, a letter and a number)
is checked in the browser: the server never sees the password. The database does refuse weaker scrypt settings.

**Sessions.** A random token in the cookie; the database keeps only its SHA-256. A session ends after 7 days without use, after 30 days at
most, on sign-out, on a password change, when someone signs the person out, and when a person is made inactive.

**Figures.** Someone who may see the dashboard receives the training rows behind it (titles, accounts, trainers, vendors, dates),
because the browser adds them up. Remarks and the person who handled a training are left out without `training_reports.view`.

`integration_credentials` is unreadable by the app role by design. The AI key in it is encrypted with `CREDENTIALS_KEY`,
never reaches a browser, and only its last four characters are shown.
