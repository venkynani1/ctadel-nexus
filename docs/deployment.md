# Deployment on Cloudflare

The app runs on Cloudflare Workers (free plan) with the existing Neon database. It does not need Vercel. Until step 6, the
Vercel version keeps working beside it on the same data, with the same passwords.

## 1. Back up and update the database

This changes the live database, so do it at a quiet moment. The two new migrations only add to it.

1. Make a backup: [Backup and recovery](backup-and-recovery.md).
2. On your own computer, with Node.js 22 or later, get the branch and put the live connection string **without pooling** in
   `.env.local` as `DATABASE_URL`. Then run:

       npm install
       npm run db:migrate

3. Check that people can still sign in on the Vercel address. Then empty `.env.local`.

## 2. Secrets

In Cloudflare, open **Workers & Pages > ctadel-nexus > Settings > Variables and Secrets** and add two values of type **Secret**:

| Name | Value |
| --- | --- |
| `DATABASE_URL` | The Neon connection string, as in Vercel |
| `CREDENTIALS_KEY` | The same value as in Vercel, or the saved AI key cannot be read |

A deployment stops while one is missing. Nothing else is needed, and no paid plan.

## 3. Address and build

1. **Settings > Domains & Routes**: turn on the `workers.dev` address.
2. **Settings > Builds**: connect this GitHub repository.
   - Branch: `cloudflare-free-optimized` (later `master`)
   - Build command: `npm run build`
   - Deploy command: `npx cf deploy --prebuilt`
3. Push a commit to that branch. Every later push deploys by itself.

## 4. Check it

1. Open `/api/health` on the new address. It should say `ok`.
2. Sign in with your usual password, from a company laptop.
3. Compare the dashboard with the Vercel version, and make one Excel and one PowerPoint report.
4. In Cloudflare, open the Worker's **Metrics** and look at **CPU time**. It should stay well below 10 ms. Error 1102 would
   mean that a request went over the limit.

## 5. People

A Super Admin adds people under **Administration > Add a user**. Each gets a temporary password that is shown once and must be
replaced at the first sign-in. To add several at once, copy `users.example.json` to `users.json` (Git ignores it), fill it in and
run `npm run db:users` with the live `DATABASE_URL`. People who already have an account are never changed.

## 6. Leave Vercel

Only when everybody works on the new address:

    npm run db:finish-cutover -- --yes

Until then the database still holds the password results that the Vercel version compares. Someone with a stolen copy of the
database could use them to sign in on the new version. This command removes them, and nobody has to change a password.
Afterwards the Vercel version refuses every sign-in. Then the Vercel project can be paused or deleted.

## Later updates

1. Back up, then run `npm run db:migrate` when `database/migrations` has a new file.
2. Push. Cloudflare builds and deploys.

## Going back

- **A bad release:** Workers & Pages > ctadel-nexus > Deployments, and choose Rollback on the one before.
- **Back to Vercel, before step 6:** open the Vercel address. Nothing else is needed. Close open import previews first: a
  preview can only be confirmed in the version that opened it.
- **Back to Vercel, after step 6:** give each person a new password with `npm run reset-password` from the `master` branch **after**
  running `update nexus.security_state set passwords_sealed = false;` in Neon.
- **The data itself:** restore the backup from step 1.
