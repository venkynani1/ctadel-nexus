# Deployment

## Before you start

You need:

- [ ] A free Supabase slot. The free plan allows two active projects, so one of the existing two must be paused first.
- [ ] The name and email of the first Super Admin, and ideally of a second one.
- [ ] A Vercel account that signs in with the GitHub account that owns this repository.
- [ ] Somewhere safe for the database password, `CREDENTIALS_KEY` and backups.
- [ ] Optional: an AI provider key, and a Microsoft app registration. Both can be added later.

## Free plan limits that affect this app

Checked on the Supabase and Vercel documentation pages on 24 December 2026. Check again if you go live much later.

| Limit | What it means here |
| --- | --- |
| Supabase pauses a project after about a week with little activity | It sends an email first. A person must restore it in the dashboard. |
| Supabase makes **no backups** | Follow [Backup and recovery](backup-and-recovery.md) every week. |
| Database of 500 MB | Files count towards it. Above it, Supabase can refuse requests. Document Repository shows the current size. A feedback report takes about 0.2 MB, a workbook about 0.5 MB. |
| 5 GB of Supabase data transfer a month | Far more than a small team should need. |
| Vercel requests up to 4.5 MB | Uploads are limited to 4 MB. |
| Vercel functions up to 300 seconds, 4 hours of processor time a month | A report from the real workbooks takes a few seconds. |
| Vercel daily jobs run once a day, some time in the chosen hour | The daily synchronization starts between 07:00 and 08:00 India time. |
| Vercel keeps logs for 1 hour | The app's own audit log is kept in the database. |
| Vercel Hobby is for personal, non-commercial use | Whether an internal team tool fits these terms is your decision. |
| Vercel Hobby deploys a private repository only when the **latest commit's author** owns the Vercel account | See step 3. |

## 1. Supabase

1. Create a project in the Mumbai region (`ap-south-1`) and save the database password.
2. Under **Authentication > Sign In / Providers**, turn off **Allow new users to sign up**. Only a Super Admin
   adds users.
3. Collect the transaction pooler connection string (port 6543), the project URL, the publishable key
   and the secret key.
4. Do **not** add the `nexus` schema to the exposed schemas of the Data API.

## 2. Database and first Super Admin

From your computer, with the live values in `.env.local`:

    npm run db:migrate
    npm run create-admin -- "Full Name" name@example.com

The second command prints a temporary password once. It refuses to run if a Super Admin exists.
Remove the live values from `.env.local` afterwards.

## 3. Vercel

1. Bring the finished branch into `master` by merging a pull request **on the GitHub website, signed in as the owner**, with
   "Create a merge commit" or "Squash and merge". The merge commit is then yours, which Vercel's free plan requires.
   Commits made by Claude or a colleague are refused. The same applies to every later update.
2. Import the GitHub repository in Vercel. The framework is detected; `vercel.json` places functions in Mumbai.
3. Add the seven variables from `.env.example` for **Production**, with `APP_URL` set to the live `https://` address.
   Mark `DATABASE_URL`, `SUPABASE_SECRET_KEY`, `CREDENTIALS_KEY` and `CRON_SECRET` as sensitive.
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
