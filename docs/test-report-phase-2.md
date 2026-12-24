# Phase 2 test report, 24 December 2026

Run on a local PostgreSQL 16 database and Supabase's own sign-in server, with a production build.

| Check | Result |
| --- | --- |
| Type check, lint, production build | Pass |
| Known vulnerabilities in runtime packages (`npm audit`) | None |
| Database and logic tests | 43 of 43 pass |
| Browser tests in Chrome | 9 of 9 pass |
| Keys or connection strings in browser files | None found |

| Test from the brief | How it was checked |
| --- | --- |
| Upload an email | .eml and .msg files are read in the logic tests |
| Paste an email | Browser test |
| Upload a screenshot | Logic test up to the request sent to the AI; no real model read one |
| Extract the details | Browser test with a stand-in AI server |
| Edit extracted details | Browser test |
| Group email | Browser test |
| Individual emails | Browser test |

Also covered: vendor import with preview, vendor export, quotations, and saving, testing and removing
the AI key. Page layout was checked by eye at desktop width, and two pages at phone width.

## Not tested yet

- **How accurately a real AI model reads requirements.** No provider key was available, so a stand-in
  server returned prepared answers. Try ten real requirements once a key is connected.
- Real vendor contacts, and pasting the drafts into Outlook.
- The live Vercel and Supabase projects, which do not exist yet.
- Browsers other than Chrome, and screen readers.
