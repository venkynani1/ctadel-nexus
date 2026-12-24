# Phase 3 test report, 24 December 2026

Run on a local PostgreSQL 16 database and Supabase's own sign-in server, with a production build.

| Check | Result |
| --- | --- |
| Type check, lint, production build | Pass |
| Known vulnerabilities in runtime packages (`npm audit`) | None |
| Database and logic tests | 57 of 57 pass |
| Browser tests in Chrome | 13 of 13 pass |

| Test from the brief | Result |
| --- | --- |
| Evaluation: required fields, optional evaluators, default mode, Word file | Pass |
| Evaluation: layout | Checked by eye in LibreOffice with one and three evaluators |
| Feedback: manual entry, Word and PDF | Pass |
| Feedback: course search, several batches, field mapping, prepared by | Pass |
| Feedback: Microsoft Forms | Pasting works. A direct connection is Phase 5. |
| Workbook: new, updated, repeated, ambiguous and restored uploads | Pass |

- Every part of the Word masters except the text and file properties is byte for byte unchanged in generated files.
- The PDF was compared by eye with the Word file, for a short report and for a long one.
- The real Metrics workbook imported all 104 trainings on a test computer, with 4 rows flagged for values to check.
  The report for the Ricoh batch shows the same dates, participants and scores as the team's original.

## Not tested yet

- **Opening the files in Microsoft Word itself.** LibreOffice was used. Please open one of each.
- How well a real AI model tidies comments. A stand-in server returned prepared answers.
- The live Vercel and Supabase projects, which do not exist yet.
