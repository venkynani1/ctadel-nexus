# Backup and recovery

The Supabase free plan makes no backups. **If nobody runs these steps, lost data cannot be recovered.**
Do it weekly and before every import or update.

## Back up

Use PostgreSQL client tools at least as new as the server, and the **session** pooler string (port 5432):

    pg_dump "$SESSION_DATABASE_URL" --format=custom --no-owner \
      --schema=nexus --file=nexus-$(date +%F).dump
    pg_dump "$SESSION_DATABASE_URL" --format=custom --no-owner --data-only \
      --table=auth.users --table=auth.identities --file=nexus-users-$(date +%F).dump

The files hold employee data and password hashes. Keep them encrypted in a restricted folder, never in
GitHub. Generated documents and uploaded
workbooks are stored in the database, so the first command includes them.

Keep a copy of `CREDENTIALS_KEY` apart from these files. Without it, a restored database cannot use its
saved AI key, and a Super Admin must enter the key again.

## Restore

Practise on an empty project, never first on the live one.

1. Create a Supabase project. Create the app's database role: `create role nexus_app nologin;`
   and `grant nexus_app to postgres;`
2. Restore the users, then the app:

       pg_restore --no-owner --data-only -d "$NEW_SESSION_URL" nexus-users-DATE.dump
       pg_restore --no-owner -d "$NEW_SESSION_URL" nexus-DATE.dump

3. Update the Vercel variables, redeploy and check the user list and the audit log.

## Paused project

Open the project in the Supabase dashboard and choose Restore. Supabase limits how long a paused project
can be restored this way, so do not leave it paused.
