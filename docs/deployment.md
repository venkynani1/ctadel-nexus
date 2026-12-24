# Deployment

## Before you start

You need:

- [ ] A free Neon account. No existing project of yours has to be paused.
- [ ] The name and email of the first Super Admin, and ideally of a second one.
- [ ] A Vercel account that signs in with the GitHub account that owns this repository.
- [ ] Somewhere safe for the database connection string, `CREDENTIALS_KEY` and backups.
- [ ] Optional: an AI provider key, and a Microsoft app registration. Both can be added later.

## Free plan limits that affect this app

Checked on the Neon and Vercel websites on 24 December 2026. Check again if you go live much later.

| Limit | What it means here |
| --- | --- |
| Neon: 1 GB per project | Files count towards it. When it is full, nothing new can be saved. Document Repository shows the current size. A feedback report takes about 0.2 MB, a workbook about 0.5 MB. |
| Neon: 100 compute hours a month | The database sleeps after 5 minutes without use and wakes by itself. At the smallest size this is about 400 hours awake a month. If it is used up, the app stops until the next month. |
| Neon: 5 GB of data transfer a month | Downloads and backups count. If it is used up, the app stops until the next month. |
| Neon: 6 hours of restore history, no scheduled backups | Follow [Backup and recovery](backup-and-recovery.md) every week. |
| Neon has no region in India | Singapore is the closest. Data is stored there. |
| Vercel requests up to 4.5 MB | Uploads are limited to 4 MB. |
| Vercel functions up to 300 seconds, 4 hours of processor time a month | A report from the real workbooks takes a few seconds. |
| Vercel daily jobs run once a day, some time in the chosen hour | The daily synchronization starts between 07:00 and 08:00 India time. |
| Vercel keeps logs for 1 hour | The app's own audit log is kept in the database. |
| Vercel Hobby is for personal, non-commercial use | Whether an internal team tool fits these terms is your decision. |
| Vercel Hobby deploys a private repository only when the **latest commit's author** owns the Vercel account | See step 3. |

## 1. Neon

1. Create a project in **AWS Asia Pacific (Singapore)**. The region cannot be changed later, and `vercel.json` runs the app
   beside it.
2. Under **Connect**, copy two connection strings: one with **Connection pooling** on, for the app, and one with it off, for
   setup and backups. Treat both like passwords, and never paste them into a chat.
3. Do not turn on Neon Auth or the Data API. The app has its own sign-in and does not need them.

## 2. Database and first Super Admin

From your computer, with `DATABASE_URL` in `.env.local` set to the string **without** pooling:

    npm install
    npm run db:migrate
    npm run create-admin -- "Full Name" name@example.com

The last command prints a temporary password once. It refuses to run if a Super Admin exists.
Remove the live value from `.env.local` afterwards.

## 3. Vercel

1. Bring the finished branch into `master` by merging a pull request **on the GitHub website, signed in as the owner**, with
   "Create a merge commit" or "Squash and merge". The merge commit is then yours, which Vercel's free plan requires.
   Commits made by Claude or a colleague are refused. The same applies to every later update.
2. Import the GitHub repository in Vercel. The framework is detected; `vercel.json` places functions in Singapore.
3. Add the four variables from `.env.example` for **Production**, with `APP_URL` set to the live `https://` address
   and `DATABASE_URL` to the string with pooling.
   Mark `DATABASE_URL`, `CREDENTIALS_KEY` and `CRON_SECRET` as sensitive.
4. Do not give Preview deployments the live values. Use a separate project or leave them unset.
5. Deploy, open `/api/health` (it should say `ok`), then sign in.
6. Connect an AI provider under Administration > AI provider. See [Administration](administration.md).
7. Connect SharePoint, OneDrive and Forms. See [Connecting Microsoft](microsoft-setup.md).

`vercel.json` calls `/api/sync` once a day at 01:30 UTC, which Vercel's free plan runs some time in that hour. It does
nothing until a Super Admin turns on the daily run.

## 4. First data and a check with real people

1. Master Data Management: import the CTaDel Metrics workbook, then the Training Requirement Status workbook. Read each preview
   before you confirm.
2. Vendor Database: import the vendor list with contacts and emails.
3. Training Reports: make the report for a month you already presented and compare it with that presentation. Open the
   PowerPoint and Excel files in Microsoft Office.
4. Make one trainer evaluation form and one feedback report, and open them in Word.
5. Sign in as an Admin and as a Viewer, and confirm each sees only what they should.
6. Make the first backup and practise restoring it.
7. Only then add the rest of the team.

## Updates

Run `npm run db:migrate` against the live database first, then deploy. To undo a release, use
**Instant Rollback** in Vercel; database changes are not rolled back, so migrations must stay compatible
with the previous release.
