# Move from Supabase to Neon: test report, 24 December 2026

The app now has its own sign-in, and needs only a PostgreSQL database. Earlier test reports mention Supabase because it was
the plan at the time. Tests ran on a local PostgreSQL 16, not on Neon itself. AI and Microsoft were stand-ins.

| Check | Result |
| --- | --- |
| Type check, lint, production build, `npm audit` for runtime packages | Pass |
| Database and logic tests | 106 of 106 pass |
| Browser tests in Chrome | 30 of 30 pass |
| Setup from an empty database, with a user that has the same rights as Neon's | Pass, up to the first Super Admin's forced password change |
| Sign-in, users, assistant, documents and reports through a transaction-mode connection pooler, as Neon uses | 11 of 11 pass |
| The Vercel setup step: no database, missing or wrong first-admin details, first run, second run, preview build | Pass |
| First sign-in with the secure cookie that is used on https | Pass |
| Both real workbooks imported | Pass; preview and import took under 1 second each |
| Backup and restore | Pass; the row counts match |
| 25 pages at phone width | No sideways scrolling |

## Sign-in

| Case | Result |
| --- | --- |
| Changing a password signs out other devices and keeps this one | Pass |
| A copied cookie after signing out | Refused |
| A reset, or making someone inactive | Signs them out at once |
| An Admin setting a Super Admin's password | Refused by the database |
| Two users with the same email | Refused |

Found and fixed on the way: the tables on Document Repository and other pages could make a phone screen scroll sideways.

## Not tested

Neon itself, Vercel, and the items listed in the [Phase 6 report](test-report-phase-6.md).
