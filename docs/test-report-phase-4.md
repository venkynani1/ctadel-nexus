# Phase 4 test report, 24 December 2026

Run on a local PostgreSQL 16 database and Supabase's own sign-in server, with a production build.

| Check | Result |
| --- | --- |
| Type check, lint, production build | Pass |
| Known vulnerabilities in runtime packages (`npm audit`) | None |
| Database and logic tests | 77 of 77 pass |
| Browser tests in Chrome | 18 of 18 pass |
| All database migrations on an empty database | Pass |

| Test from the brief | Result |
| --- | --- |
| Monthly and annual reports, Excel and PowerPoint | Pass |
| Trainings that run across months | Pass |
| Missing or doubtful dates, repeated rows | Listed for a decision, never assigned |
| Status reconciliation, headline against detail | Pass; a report that does not agree is refused |
| Excel formatting | Filters, frozen headers, colours and real dates checked in the file; layout by eye in LibreOffice |
| PowerPoint slide validation | Every slide is checked before it is saved; layout by eye in LibreOffice |

With the real workbook of 24 December, on a test computer:

- Every formula in the Excel files gave the stored result again when LibreOffice recalculated it.
- **October** has 77 trainings: 62 completed, 8 on going, 7 cancelled. CTaDel, the completed Mavericks and OD, and the cancelled
  Demand Based trainings match the team's deck. Demand Based has 20 completed where the deck has 19. The deck's WIP
  and scheduled rows are no longer in the workbook in that form, and the deck had no Masterclass row (8 here).
- **November** has 57 trainings. The team's deck says 49, which is exactly the number that *began* in November. The other 8
  began earlier and were still running.
- The import takes about 2 seconds and the slowest report about 1 second.

## Not tested yet

- **Opening the files in Microsoft PowerPoint and Excel.** LibreOffice was used. Please open one of each.
- The live Vercel and Supabase projects, which do not exist yet.
