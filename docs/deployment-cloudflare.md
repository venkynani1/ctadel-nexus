# Deployment on Cloudflare

The app can run on Cloudflare Workers with the same Neon database. The Vercel setup is unchanged, and both can run side by
side while you check. Cloudflare builds the app with [vinext](https://github.com/cloudflare/vinext) instead of `next build`.

## Plan

Use **Workers Paid** (from $5 a month). The free plan allows 10 ms of processor time for each request. Measured locally on
28 December 2026, a page takes about 18 to 36 ms and a sign-in about 360 ms, because password checks are slow on purpose.
Cloudflare stops requests that keep going over the limit with error 1102. Change the plan **before** the first deployment: a version
deployed on the free plan keeps the old limit until the next deployment.

## First deployment

1. In Cloudflare, open **Workers & Pages** and the Worker `ctadel-nexus`.
2. Under **Settings > Domains & Routes**, turn on the `workers.dev` address and note it.
3. Under **Settings > Variables and Secrets**, add three values, each with the type **Secret**:

   | Name | Value |
   | --- | --- |
   | `DATABASE_URL` | The pooled Neon address (the host contains `-pooler`), the same as in Vercel |
   | `CREDENTIALS_KEY` | The same value as in Vercel, or the saved AI key cannot be read |
   | `APP_URL` | The address people open, such as `https://ctadel-nexus.example.workers.dev`, with no `/` at the end |

4. Under **Settings > Builds**, connect this GitHub repository and its branch, with
   - build command `npx cf build`
   - deploy command `npx cf deploy --prebuilt`
5. Push a commit to that branch. A deployment stops if one of the secrets is missing.
6. Open `/api/health`. It should say `ok`. Then sign in with your usual account.

## Database updates

The Vercel build updates the database; the Cloudflare build does not. If you stop using Vercel, run `npm run db:migrate` with the
live, **unpooled** `DATABASE_URL` before each release that adds a file to `database/migrations`.

## What differs from Vercel

`vite.config.ts` replaces `src/lib/platform.ts` with `src/lib/platform.workers.ts`. Keep their exports the same.

| | Vercel | Cloudflare |
| --- | --- | --- |
| Files in `templates` | Read from disk | Built into the server code, never public |
| Database connections | Shared between requests | One for each transaction, through Neon's pooler |
| Visitor address for sign-in limits | `X-Forwarded-For` | `CF-Connecting-IP`. A visitor can fake the other one here. |

`placement` in `cloudflare.config.ts` keeps the app beside the database in Washington, D.C. Change it if the database moves.

## Checking it locally

With `.env.local` filled in as in [Local development](local-development.md), run `npm run build:vinext` and then
`npm run start:vinext -- --port 3000`. The browser tests work against it as they do against Next.js.
