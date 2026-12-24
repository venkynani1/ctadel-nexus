# Deployment

Everything here happens in the browser. Nothing has to be installed.

## Free plan limits that affect this app

Checked on the Neon and Vercel websites on 24 December 2026. Check again if you go live much later.

| Limit | What it means here |
| --- | --- |
| Neon: 1 GB per project | Files count towards it. When it is full, nothing new can be saved. Document Repository shows the current size. A feedback report takes about 0.2 MB, a workbook about 0.5 MB. |
| Neon: 100 compute hours a month | The database sleeps after 5 minutes without use and wakes by itself. At the smallest size this is about 400 hours awake a month. If it is used up, the app stops until the next month. |
| Neon: 5 GB of data transfer a month | Downloads and backups count. If it is used up, the app stops until the next month. |
| Neon: 6 hours of restore history, no scheduled backups | Follow [Backup and recovery](backup-and-recovery.md) every week. |
| The app and its database must be in the same region | Every page asks the database several questions, one after another. The live Neon project is in Washington, D.C. (`iad1`), so `vercel.json` runs the app there too. To move, create a Neon project in the new region and change `regions` in `vercel.json` with it. Neon has no region in India. Singapore (`sin1`) is the closest. |
| Vercel requests up to 4.5 MB | Uploads are limited to 4 MB. |
| Vercel functions up to 300 seconds, 4 hours of processor time a month | A report from the real workbooks takes a few seconds. |
| Vercel daily jobs run once a day, some time in the chosen hour | The daily synchronization starts between 07:00 and 08:00 India time. |
| Vercel keeps logs for 1 hour | The app's own audit log is kept in the database. |
| Vercel Hobby is for personal, non-commercial use | Whether an internal team tool fits these terms is your decision. |
| Vercel Hobby deploys a private repository only when the **latest commit's author** owns the Vercel account | See step 1. |

## 1. Merge the code

On GitHub, signed in as the owner, open the pull request and choose **Merge pull request**. The merge has to be yours, because
Vercel's free plan refuses private code whose latest commit is by Claude or a colleague. The same applies to every update.

## 2. Create the project in Vercel

1. **Add New > Project**, and import `ctadel-nexus`. Leave the build settings as they are.
2. Open **Environment Variables** and add these four for **Production** only:

   | Name | Value |
   | --- | --- |
   | `FIRST_ADMIN_NAME` | Full name of the first Super Admin |
   | `FIRST_ADMIN_EMAIL` | Their email |
   | `FIRST_ADMIN_PASSWORD` | A temporary password: 12 or more characters, with a letter and a number |
   | `CREDENTIALS_KEY` | 40 or more random characters, for example from a password manager. Keep a copy: saved AI and Microsoft keys cannot be read without it. |

3. Press **Deploy**. This first try **stops with "No database is connected"**. That is expected.

## 3. Connect Neon

1. In the project, open **Storage**, choose **Create Database** and then **Neon**.
2. The region named in `vercel.json` (now Washington, D.C., `iad1`), **Auth off**, the **Free** plan. The region cannot be changed later, and the app must run beside it.
3. Connect it to this project for **Production only**. Untick Preview and Development, or test versions of the app would use the
   real data. Leave the name prefix empty. Vercel then fills in `DATABASE_URL` by itself.
4. Open **Deployments**, and choose **Redeploy** on the last one. The build creates the tables and the first Super Admin.
5. Open `/api/health` on the live address. It should say `ok`. Then sign in and choose a new password.
6. Delete the three `FIRST_ADMIN_` variables.

If the build stops, the end of its log says what to correct.

**Optional, later:** `CRON_SECRET` (another 40 random characters) is needed only for the daily synchronization, which runs some
time between 07:00 and 08:00 India time after a Super Admin turns it on. `APP_URL` is needed only if the app gets its own
domain and Vercel does not pick it up. Connect the AI provider under Administration > AI provider, and SharePoint, OneDrive
and Forms with [Connecting Microsoft](microsoft-setup.md).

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

Merge the next pull request yourself. The build updates the database first and the new version goes live after that. To undo
a release, use **Instant Rollback** in Vercel. Database changes are not rolled back, so migrations must stay compatible with
the previous release. Make a backup before an update.
