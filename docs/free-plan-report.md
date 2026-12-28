# Free plan report

28 December 2026, branch `cloudflare-free-optimized`. **Everything here was measured on one computer, in Cloudflare's own runtime
(workerd), with invented data and a local PostgreSQL behind a stand-in for Neon's web address. It has not run on Cloudflare or
against the real Neon yet.** Step 4 of [Deployment](deployment.md) says what to check there.

## What changed

| | Before (Vercel) | Now |
| --- | --- | --- |
| Pages | Made on the server for each click | Static files, unlimited and free |
| Password check | scrypt on the server | The same scrypt on the person's device |
| Excel reading, reports, Word, PDF | On the server | In a background thread of the browser |
| Import comparison and saving | On the server | In PostgreSQL, one transaction |
| Dashboard figures | Server | Browser, with the same code as the reports |
| Database access | Several questions for each page | One request for each page |

Neon Auth was considered and not used. It is in beta, cannot take over the existing password hashes, and would add a second list of
people beside the existing profiles.

## Processor time

Limit: 10 ms for each request. *Own code* comes from the V8 profiler and is a lower bound. *Whole runtime* is all processor time of
the local process, with about 3 ms that even an empty request takes there, and is an upper bound. Cloudflare's own figure should lie between.

| Request | Own code, ms | Whole runtime, ms | Answer, KB |
| --- | --- | --- | --- |
| (router only, no database) | 0.07 | 3.4 | 0.0 |
| health | 0.15 | 3.9 | 0.0 |
| sign-in settings | 0.15 | 4.0 | 0.0 |
| who am I | 0.15 | 4.0 | 1.7 |
| dashboard page | 0.35 | 4.2 | 2.1 |
| report rows, first load (600 rows) | 0.31 | 4.8 | 157.6 |
| report rows, unchanged | 0.17 | 4.0 | 1.8 |
| users page | 0.15 | 3.8 | 2.3 |
| user page | 0.17 | 3.9 | 6.8 |
| master data page | 0.15 | 3.6 | 2.2 |
| import preview page (1,200 new rows) | 0.53 | 6.6 | 462.5 |
| accounts page | 0.16 | 3.9 | 3.4 |
| feedback list | 0.19 | 4.0 | 15.9 |
| audit log | 0.16 | 4.3 | 13.8 |
| PowerPoint template | 0.13 | 4.0 | 105.5 |
| account logo | 0.15 | 4.0 | 4.8 |
| upload: 450 KB of a workbook | 1.11 | 6.6 | 0.0 |
| upload: 150 rows (271 KB) | 0.83 | 6.0 | 0.0 |
| workbook download, one piece | 0.21 | 5.0 | 264.8 |
| save name | 0.17 | 4.1 | 0.0 |
| AI: 1.2 MB of image text | 2.93 | 14.2 | 0.3 |
| AI: scanned PDF of 4 MB | 7.83 | 30.0 | 0.3 |
| AI: pasted text | 0.89 | 5.8 | 0.1 |

Before, the same kind of measurement of the whole runtime gave 18 to 36 ms for a page and about 360 ms for a sign-in.

## Time a person waits (this computer, no network)

| | Now | Vercel version, same computer |
| --- | --- | --- |
| Sign in and see the dashboard | 451 ms | 356 ms |
| Monthly Excel, 600 trainings | 185 to 214 ms | 77 to 288 ms |
| Monthly PowerPoint | 260 to 303 ms | 96 to 205 ms |
| Annual Excel / PowerPoint | 237 / 191 ms | 150 / 113 ms |
| Preview / import of 600 requirements | 856 / 280 ms | not measured |
| Preview / import of 1,200 metrics rows | 1,402 / 406 ms | not measured |

## Same results as before

The version on Vercel and this one ran side by side on one database, with 600 requirements and 1,200 metrics rows.

- 13 files (four months and a year in Excel and PowerPoint, feedback in Word and PDF, an evaluation) are the same in every part inside them, apart
  from the time of making. The PDF looks the same pixel by pixel.
- 17 screens have the same text. The only difference in the picture is how the browser scales the logo.
- The new comparison in the database gave the same answer as the earlier code for 12 random workbooks after one another.

## Tests

101 logic and database tests and 18 browser tests pass, in Chromium.

| Asked for | Result |
| --- | --- |
| Build, Cloudflare runtime | Pass, local runtime |
| Accounts, temporary password, change, wrong password, session end | Pass |
| Roles, refused access, forged requests | Pass, also against the API directly |
| Dashboard, Excel upload, duplicates, updates, restore | Pass |
| Excel, PowerPoint, feedback, evaluation, PDF | Pass, and equal to the earlier version |
| AI | Pass with a stand-in, not with a real provider |
| Transactions, wrong or missing pieces of an upload | Pass |
| Five people at once | 300 requests, none failed |
| Phone size | Four pages checked, no sideways scrolling |
| Microsoft Edge | **Not tested.** It uses the same engine as Chrome |
| Files opened in Microsoft Office | **Not tested.** Their parts equal those of the earlier version |
| Memory on Cloudflare, cold start | **Not measured.** They need the real deployment |
| Real Neon, real data | **Not tested** |

## Free limits and what five people use

| Limit | Allowed | Expected |
| --- | --- | --- |
| Cloudflare requests to the API | 100,000 a day | 5 people with 200 clicks: about 2,000 |
| Static files | Unlimited | |
| Cloudflare builds | 3,000 minutes a month | A build takes about a minute |
| Neon storage | 1 GB | Each uploaded workbook adds its own size |
| Neon processor | 100 hours at 1 CU, about 400 at the smallest size | It sleeps after 5 minutes without use |
| Neon data transfer | 5 GB a month | The rows behind the figures are sent again only when they change |

Expected cost: 0 a month, without the AI provider. The expected use is an estimate. When a limit is reached, the app stops until the
limit starts again; nothing is charged.

## What is left

1. **Large scanned PDFs for the AI** may go over 10 ms (see the table). Cloudflare allows this now and then. If error 1102 appears, upload
   a screenshot of the page instead: pictures are made smaller first. PDFs with real text are read in the browser and are not affected.
2. The rule for new passwords is checked only in the browser, because the server never sees the password.
3. People who may see the dashboard receive the rows behind it. See [Server interface](api.md).
4. Import previews that were opened on Vercel cannot be confirmed here, and the other way round.
5. The repository is public and holds the Word and PowerPoint masters and 13 account logos. Decide whether it should be private.
