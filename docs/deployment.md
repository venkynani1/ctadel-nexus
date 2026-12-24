# Deployment

## Free plan limits that affect this app

- Supabase allows two active free projects, pauses a project after about a week without activity, and
  makes **no automatic backups** on the free plan. See [Backup and recovery](backup-and-recovery.md).
- The free database holds 500 MB, and generated documents and workbooks count towards it. A feedback
  report takes about 0.2 MB and a workbook about 0.5 MB.
- Vercel accepts requests up to 4.5 MB, so uploads are limited to 4 MB.
- Vercel's Hobby plan is for personal, non-commercial use under its terms.

Check both pricing pages before go-live, because limits change.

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

1. Import the GitHub repository. The framework is detected; `vercel.json` places functions in Mumbai.
2. Add the seven variables from `.env.example` for **Production**, with `APP_URL` set to the live `https://` address.
   Mark `DATABASE_URL`, `SUPABASE_SECRET_KEY`, `CREDENTIALS_KEY` and `CRON_SECRET` as sensitive.
3. Do not give Preview deployments the live values. Use a separate project or leave them unset.
4. Deploy, open `/api/health` (it should say `ok`), then sign in.
5. Connect an AI provider under Administration > AI provider. See [Administration](administration.md).
6. Connect SharePoint, OneDrive and Forms. See [Connecting Microsoft](microsoft-setup.md).

`vercel.json` calls `/api/sync` once a day at 01:30 UTC, which Vercel's free plan runs some time in that hour. It does
nothing until a Super Admin turns on the daily run.

## Updates

Run `npm run db:migrate` against the live database first, then deploy. To undo a release, use
**Instant Rollback** in Vercel; database changes are not rolled back, so migrations must stay compatible
with the previous release.
