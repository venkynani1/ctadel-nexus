# Backup and recovery

Neon's free plan keeps 6 hours of history and makes no scheduled backups. **If nobody runs these steps, older data
cannot be recovered.** Do it weekly and before every import or update.

## Back up

Use PostgreSQL client tools at least as new as the server, and the connection string **without** pooling:

    pg_dump "$DIRECT_DATABASE_URL" --format=custom --no-owner \
      --schema=nexus --file=nexus-$(date +%F).dump

This one file holds everything: records, users, generated documents and uploaded workbooks. It contains employee data and
password hashes. Keep it encrypted in a restricted folder, never in GitHub.

Keep a copy of `CREDENTIALS_KEY` apart from these files. Without it, a restored database cannot use its
saved AI key, and a Super Admin must enter the key again.

## Restore

Practise on an empty project, never first on the live one.

1. Create a Neon project. Create the app's database role: `create role nexus_app nologin;`
   and `grant nexus_app to current_user;`
2. Restore:

       pg_restore --no-owner -d "$NEW_DIRECT_URL" nexus-DATE.dump

3. Update the secret `DATABASE_URL` in Cloudflare and check the user list and the audit log.

## A mistake in the last 6 hours

Neon can return the database to an earlier moment under **Backup & Restore**. Everything saved after that moment is lost, so
make a backup first.
