# Server interface

There is no public API. `GET /api/health` reports whether the database answers and needs no sign-in.

These make a file from the current data, send it and store nothing:

| Address | Permission |
| --- | --- |
| `POST /training-reports/file` | `training_reports.export` |
| `POST /training-feedback/file` | `training_feedback.create` |
| `POST /trainer-evaluation/file` | `trainer_evaluation.create` |
| `GET /administration/audit/export` | `administration.export` |
| `GET /master-data/{id}/file` (an original workbook) | `master_data.export` or `manage` |
| `GET /master-data/accounts/{id}/logo` | `master_data.view` |

Everything else runs through server-rendered pages and these server actions:

| Action | Permission |
| --- | --- |
| `signIn` | None; limited to 8 tries per person and 50 per address in 15 minutes |
| `signOut` | None |
| `changePassword`, `updateName` | Signed in, own account only |
| `createUser` | `administration.create` |
| `updateUser`, `resetPassword` | `administration.edit` |
| `saveOverrides`, `saveRole` | `administration.manage`, and the database also requires Super Admin |
| `readRequirement`, `createRequirement` | `vendor_enquiry.create` |
| `updateRequirement` | `vendor_enquiry.edit` |
| `tidyComments` | `training_feedback.create` |
| `uploadWorkbook`, `restoreVersion`, `confirmImport`, `rejectImport` | `master_data.manage` |
| `saveSource`, `saveStatuses` (report settings) | `master_data.manage` |
| `showAs`, `separate`, `saveLogo`, `removeLogo` (accounts) | `master_data.manage` |
| `saveAi`, `testAi`, `disconnectAi` | `integrations.manage` |

## Security model

1. `src/proxy.ts` refreshes the session and sets the content security policy. It is not the boundary.
2. Each page and action checks the user and the permission on the server, and validates its input.
3. `withUser` runs queries as the restricted role `nexus_app` with the user's ID. Row-level security
   applies the same permissions again, so a missed check in the app still returns nothing.

`withSystem` skips step 3. Use it only where no user exists, such as sign-in limits, or for
saved credentials after a permission check.

Passwords are stored as salted scrypt hashes. A session is a random token in a cookie that scripts cannot read; the database
keeps only its SHA-256. It ends after 7 days without use, after 30 days at most, on sign-out, on a password change and when a
person is made inactive. The app role can read neither passwords nor sessions. The Neon Data API must stay off, and
no key reaches the browser. `integration_credentials` is unreadable by the app role by design. The AI key in it is
encrypted with `CREDENTIALS_KEY`, and only its last four characters are ever shown.
