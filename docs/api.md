# Server interface

There is no public API. `GET /api/sync` runs the daily synchronization and needs `CRON_SECRET` as a bearer token.
`GET /api/health` reports whether the database answers and needs no sign-in.
`GET /vendors/export` downloads the vendor workbook (`vendors.export`), or the empty import template with
`?template` (`vendors.manage`). `GET /documents/{id}` downloads a generated document (view permission on
its module, plus `export` on that module or on `documents`; `?view` opens PDF and picture files in the browser).
`GET /administration/audit/export` downloads the audit log (`administration.export`). `GET /master-data/{id}/file` downloads an original workbook
(`master_data.export` or `manage`). `GET /master-data/accounts/{id}/logo` shows an account logo (`master_data.view`).
`GET /integrations/{sharepoint,onedrive}/download` downloads a file from Microsoft, and
`GET /integrations/microsoft/callback` finishes a sign-in started by the same person (both `integrations.manage`).
Everything else runs through server-rendered pages and these server actions:

| Action | Permission |
| --- | --- |
| `signIn` | None; limited to 8 tries per person and 50 per address in 15 minutes |
| `signOut` | None |
| `changePassword`, `updateName` | Signed in, own account only |
| `createUser` | `administration.create` |
| `updateUser`, `resetPassword` | `administration.edit` |
| `saveOverrides`, `saveRole` | `administration.manage`, and the database also requires Super Admin |
| `createVendor` | `vendors.create` |
| `updateVendor` | `vendors.edit` |
| `saveContact`, `saveTrainer` | `vendors.create` to add, `vendors.edit` to change |
| `addQuotation` | `vendor_commercials.create` |
| `importVendorFile` | `vendors.manage` |
| `readRequirement`, `createRequirement`, `createEnquiry` | `vendor_enquiry.create` |
| `updateRequirement`, `saveEmail`, `undoSent`, `setReplied` | `vendor_enquiry.edit` |
| `createEvaluation` | `trainer_evaluation.create` |
| `saveResult` | `trainer_evaluation.edit` |
| `createManual`, `createSmart`, `tidyComments` | `training_feedback.create` |
| `uploadWorkbook`, `restoreVersion`, `confirmImport`, `rejectImport` | `master_data.manage` |
| `generateReport` | `training_reports.create` |
| `saveSource`, `saveStatuses` (report settings) | `master_data.manage` |
| `showAs`, `separate`, `saveLogo`, `removeLogo` (accounts) | `master_data.manage` |
| `saveAi`, `testAi`, `disconnectAi` | `integrations.manage` |
| Everything in `integrations/actions.ts` | `integrations.manage`; `compareNow` also needs `master_data.manage` |
| `linkResponses`, `setLeftOut`, `unlinkResponses` | `training_feedback.edit` |
| `ask` (assistant) | `assistant.view`; every lookup also needs the permission of its module |
| `addDocument` | `create` or `edit` on `vendors` (profiles) or `vendor_commercials` (quotations), or `documents.create` with view of that module |
| `setArchived` | `documents.edit` |
| `createFromForms` | `training_feedback.create` and `edit` |

## Security model

1. `src/proxy.ts` refreshes the session and sets the content security policy. It is not the boundary.
2. Each page and action checks the user and the permission on the server, and validates its input.
3. `withUser` runs queries as the restricted role `nexus_app` with the user's ID. Row-level security
   applies the same permissions again, so a missed check in the app still returns nothing.

`withSystem` skips step 3. Use it only where no user exists, such as sign-in limits and synchronization, or for
saved credentials after a permission check.

Passwords are stored as salted scrypt hashes. A session is a random token in a cookie that scripts cannot read; the database
keeps only its SHA-256. It ends after 7 days without use, after 30 days at most, on sign-out, on a password change and when a
person is made inactive. The app role can read neither passwords nor sessions. The Neon Data API must stay off, and
no key reaches the browser. `integration_credentials` is unreadable by the app role by design. The AI key in it is
encrypted with `CREDENTIALS_KEY`, and only its last four characters are ever shown.
The Microsoft client secret and sign-ins are encrypted the same way. Sign-ins use PKCE and a one-time state.
