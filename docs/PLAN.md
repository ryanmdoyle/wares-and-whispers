# Wares & Whispers: from sandbox to live app

The plan for moving Wares & Whispers from a static, browser-only app to a hosted app with
accounts, a database, multiple parties per campaign and a player view.

Built on the `claude/app-architecture-schema-n851fx` branch and cut over on 29 November 2026:
`main` now deploys to Vercel at `waresandwhispers.com`, and the GitHub Pages site is retired.

## Where things stand (28 November 2026)

**Done**

- The code for phases 1 to 6 is on this branch and tested (unit, database and browser
  walkthroughs).
- **Vercel:** the project builds this branch as production and runs in Portland (`pdx1`), at
  `waresandwhispers.com`. Production builds apply new database migrations before going live
  (`scripts/migrate-on-deploy.mjs`, needs `DIRECT_URL` in Vercel).
- **Sign-in works,** including "Forgot your password?", and the player link works live on a
  phone.
- **Supabase:** a free organization called "Wares & Whispers", separate from your other projects
  so this app gets its own allowances (5 GB of transfer a month and so on; they're per
  organization), with a project called "Wares & Whispers" in us-west-2 (Oregon). The app's
  functions run beside it in Vercel's Portland region (`pdx1`). Data API off and GitHub not
  connected (the schema is Prisma's migrations) were the settings recommended at creation.
- **Sign-in:** email and password only for now. Discord and Google stay off; the sign-in page only
  offers what `SIGN_IN_PROVIDERS` names, and unset means email only.
- **Domain:** `waresandwhispers.com`, bought at Cloudflare's registrar, so its DNS is managed in
  Cloudflare.
- **Email sender:** Resend, chosen over SendGrid because it stays free (3,000 emails a month,
  100 a day; SendGrid has had no free plan since 2025).

- **Migrations deploy themselves:** `DIRECT_URL` is set in Vercel, and the player-link migration
  went out through a production build on its own.

- **Email:** sign-up confirmations and password resets go out through Resend from
  `no-reply@waresandwhispers.com`, using the email templates in step 4 of "Setting up
  Supabase". Both tested on the live site.

**Next**

Cut over: Vercel deploys `main` to `waresandwhispers.com`, and the first production deploy from
`main` went out on 29 November 2026. Other branches get preview deployments. The ideas under
"Later" are what's next.

## Decisions

| Question     | Decision                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------- |
| Framework    | Keep SvelteKit + Svelte 5                                                                                           |
| Auth         | Supabase Auth: email/password (Discord, Google optional)                                                            |
| Database     | Supabase Postgres, accessed only from the server with Prisma                                                        |
| Hosting      | Vercel Hobby (free). Cloudflare Workers Paid ($5) also works: `DEPLOY_TARGET=cloudflare`. Why: [COSTS.md](COSTS.md) |
| Live updates | Supabase Realtime **broadcast** (a "something changed" ping; no data in it)                                         |
| Generator    | Stays public: anyone can build towns from seeds and links without an account                                        |
| Players      | Start with a read-only link per party (no player accounts); accounts later                                          |
| Parties      | A campaign (the world) can have several parties; it starts with one                                                 |

## Architecture in one page

**Code owns the content; the database owns the campaign.** Item lists, sizes, regions, built-in
families and rumour tables stay as versioned TypeScript tables (seed stability depends on it).
The database stores only what a DM made or what a party did.

**Three kinds of logic:**

1. _Pure rules_ (`src/lib`): the generator, prices, standing, must-haves, word of kin, search,
   templates. Unchanged, runs in the browser (public generator) and on the server.
2. _Sync code_ that exists only because data is copied (renaming surnames across towns, scanning
   every town for used names, walking every town for the Party page). Replaced by references
   (surname placeholders, foreign keys) and queries.
3. _User actions_ (`src/lib/server`): one thin function per action. It checks access, loads,
   runs the pure function, writes in a transaction and pings the party's players.

**Surnames are stored as placeholders.** Generated text stores `{fam_weapons}` where the
weapons family's surname goes and fills it in for display, so renaming a family is a one-row
update. DM-typed text gets the same treatment when it's saved.

**What players see is built on the server.** Rumour truth, quirks, bargaining, notes and anything
the party hasn't seen are never sent to a player's browser.

**World state vs party state.** Towns, shops, keepers, stock and rumours belong to the campaign.
Who met whom, standing, notes about keepers, rumours heard, purchases, orders, revealed towns and
current location belong to a party. Stock is shared: if one party buys the last longsword, it's
gone for everyone.

The schema is in [`prisma/schema.prisma`](../prisma/schema.prisma).

## Ground rules

- `npm test`, `npm run check` and `npm run build` pass after every step.
- The golden seed tests never change for a released content version.
- Schema changes only through Prisma migrations. RLS is on for every table, with no policies: the
  server (Prisma) bypasses it and the browser's Supabase key can read nothing.
- Prices are whole copper pieces in the database (`priceCp`), gold pieces in the app.
- DM-only fields are stripped on the server, never hidden with CSS for players.

## Steps

Legend: 🧑 needs you (accounts, keys, clicks in a dashboard) · 🤖 code on this branch

### Phase 1: Groundwork (pure code, nothing external)

- [x] 🤖 1.1 This plan
- [x] 🤖 1.2 Surname placeholders: `src/lib/render.ts` (`tokenFamilies`, `renderText`,
      `tokenizeText`, `renderSettlement`, `tokenizeSettlement`, `renderFamily`,
      `tokenizeFamily`). Test: for every golden seed, building with placeholders and filling them
      in gives exactly today's town.
- [x] 🤖 1.3 Copper-piece helpers for the database boundary

### Phase 2: Schema

- [x] 🤖 2.1 Prisma 7, `prisma/schema.prisma`, `prisma.config.ts`
- [x] 🤖 2.2 Initial migration SQL (generated, plus RLS on every table, checked by a test)
- [x] 🤖 2.3 Mapping layer (`src/lib/server/rows.ts`): a `Settlement` to rows and back, with a
      party's state merged in, so the existing UI and pure functions keep working. Round-trip
      tests, plus `npm run test:db` against a real Postgres.

### Phase 3: Platform

- [x] 🧑 3.1 Supabase project. Collect: project URL, publishable (anon) key, and the
      transaction pooler, session pooler and direct connection strings.
- [x] 🧑 3.2 Supabase Auth settings (details under "Setting up Supabase" below)
- [x] 🧑 3.3 Vercel project (details under "Setting up Vercel" below)
- [x] 🧑 3.4 Run the first migration from your machine: `npm run db:migrate` (with `DIRECT_URL`
      in `.env`)
- [x] 🤖 3.5 Hosting. Builds target Vercel by default (`adapter-vercel`, one region next to the
      database, one Prisma client shared across requests); `DEPLOY_TARGET=cloudflare` targets
      Workers (Hyperdrive, a client per request; checked in workerd locally). What differs
      between hosts lives in `src/lib/server/platform/`, picked by the `#platform` import.
      `/api/health` runs a query and lists applied migrations. Cloudflare's free plan is too
      tight on CPU per request for this app; see [COSTS.md](COSTS.md).
- [x] 🤖 3.6 Supabase auth in `hooks.server.ts` (`locals.supabase`, `locals.user` checked with
      `getClaims`), profile row created on first sign-in, `/login` (email and password, Discord,
      Google), `/auth/callback`, `/logout`, account menu in the header. Checked locally up to the
      redirect to Supabase; signing in for real needs 3.1 and 3.2.

**Milestone:** a preview URL where you can sign up, sign in, and see your name come back from
Postgres.

#### Setting up Supabase (3.1, 3.2)

1. Create a project. From **Project Settings → API** take the project URL and the publishable
   (anon) key. From **Connect** take the **session pooler** and **direct** connection strings.
2. **Authentication → Sign In / Providers:** email on. That's all the app needs. Discord and
   Google are optional, for later: create an app at discord.com/developers (OAuth2 page) or an
   OAuth client in the Google Cloud console, give it the callback URL Supabase shows
   (`https://<project>.supabase.co/auth/v1/callback`), paste its client ID and secret into
   Supabase, then set `SIGN_IN_PROVIDERS` (e.g. `discord,google`) on the server so the sign-in
   page offers them. Leave "Allow users without an email" off.
3. **Authentication → URL Configuration:** Site URL `https://waresandwhispers.com`. Redirect
   URLs: `https://waresandwhispers.com/**`, `http://localhost:5173/**`, and for Vercel's preview
   deployments `https://*-<your-vercel-account>.vercel.app/**` (preview addresses end in your
   account's name; a bare `*.vercel.app` would accept any Vercel site).
4. **Authentication → Emails:** so email links work even when opened in a different browser
   (a phone's mail app, say), change the link in two templates. Supabase's default links only
   work in the browser that asked for the email.
   - **Confirm signup:** `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email`
   - **Reset password:**
     `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=/account/password`

   "Forgot your password?" on the sign-in page sends the reset email; its link signs you in at
   `/account/password` to choose a new one. Signed in, the Campaigns page links there too.

5. **Authentication → Emails → SMTP Settings:** Supabase's built-in sender only delivers to your
   own team's addresses, a couple an hour, so anyone else's sign-up email never arrives until
   this is set. Turn on custom SMTP: sender `no-reply@waresandwhispers.com`, named "Wares &
   Whispers", host `smtp.resend.com`, port `465`, username `resend`, password the Resend API key.
   (Resend's Supabase integration can fill this in instead. For SendGrid it would be host
   `smtp.sendgrid.net`, username `apikey`.)

   Then send yourself a sign-up to check it arrives, and raise **Authentication → Rate Limits →
   emails sent per hour** if it's too low.

6. **Data API:** off (offered when creating the project, or Project Settings → Data API). The app
   never uses it. Even on, every table has RLS on with no policies, so the publishable key can't
   read anything.
7. **Realtime → Settings:** leave public channels allowed (the default). Player pages listen on
   a public channel per campaign; the messages carry no data.

#### Setting up Vercel (3.3)

1. **Project:** vercel.com → Add New → Project → import this repo (the Hobby plan is free).
   Framework: SvelteKit (detected). Build command `npm run build`. The first deploy builds
   `main`, which is the production branch (Settings → Environments → Production → Branch
   Tracking; older dashboards have it under Settings → Git). A fresh clone installs and builds
   with no settings at all (`npm ci` generates the Prisma client), so a failed build means
   something else.
2. **Region:** nothing to set. The app runs in one region, Portland (`pdx1`), beside the
   Supabase project in us-west-2 (`vite.config.ts`). If the database ever moves, set
   `FUNCTION_REGION` to the Vercel region beside it.
3. **Environment variables:** `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and
   `DATABASE_URL` = Supabase's **transaction pooler** string (port 6543), for Production and
   Preview. `DIRECT_URL` = the **session pooler** string (port 5432), for Production only:
   production builds apply new migrations with it before going live, and stop (leaving the
   previous deployment live) if it's missing or a migration fails. Preview builds don't migrate,
   since they share the database. Redeploy after adding or changing variables. Later, if you
   switch on Discord or Google: `SIGN_IN_PROVIDERS`.
4. **Keep-alive:** `vercel.json` already schedules a daily visit to `/api/health`, which keeps
   the free Supabase project from pausing after a week without use. Nothing to set up.
5. **Address:** Settings → Domains → add `waresandwhispers.com` and `www.waresandwhispers.com`
   (redirecting to the first). In Cloudflare DNS add the records Vercel shows, set to "DNS only"
   (grey cloud) so Vercel handles HTTPS.
6. Open `/api/health` on the deployment. It should list the `init` migration.

#### Or Cloudflare Workers ($5/month Workers Paid plan)

1. **Hyperdrive:** `npx wrangler hyperdrive create wares-and-whispers --connection-string="<session pooler string>"`
   and put the id it prints in `wrangler.jsonc`.
2. **Worker:** Workers & Pages → Create → Import a repository → this repo. Build command
   `npm run build:cloudflare`, deploy command `npx wrangler deploy`.
3. **Variables:** `PUBLIC_SUPABASE_URL` and `PUBLIC_SUPABASE_PUBLISHABLE_KEY` in
   `wrangler.jsonc` or the dashboard.
4. **Keep-alive:** add a Cron Trigger, or any free scheduled ping of `/api/health` every few days.

#### Running it locally

1. Copy `.env.example` to `.env` and fill it in. A local Postgres (or the Supabase CLI's) works
   for `DATABASE_URL` and `DIRECT_URL`.
2. `npm install`, `npm run db:migrate`, `npm run dev`, then open
   `http://localhost:5173/api/health`. (`npm run dev:cloudflare` runs it in Cloudflare's runtime
   instead.)
3. Without Supabase, the sign-in page offers **Sign in as the test DM** (dev server only; it
   doesn't exist in production builds).
4. `npm run test:db` runs the database tests against `TEST_DATABASE_URL` (a throwaway
   database with the migrations applied).

### Phase 4: The DM's data on the server

- [x] 🤖 4.1 Access: `requireCampaign` (members only; anyone else gets a 404) and `dmAccess` for
      every page and endpoint under `/c/[campaignId]`. Ids in URLs go through a uuid matcher.
- [x] 🤖 4.2 Campaign actions: create (optionally copying families), rename, settings, delete
      (owner only)
- [x] 🤖 4.3 Family actions: save (text stored with placeholders) and reset. No rename sweep: a
      renamed family shows its new name in every saved town.
- [x] 🤖 4.4 Rumour bank and must-haves actions
- [x] 🤖 4.5 Town actions as `TownOp`s (`src/lib/server/towns.ts`): each runs the same pure
      function the browser-only app runs and writes only what changed. One change to a town at a
      time (row lock).
- [x] 🤖 4.6 Routes: `/c` (campaigns, import), `/c/[id]/towns`, `/c/[id]/towns/[townId]`,
      `/c/[id]/towns/new`, `/c/[id]/families`, `/c/[id]/rumors`, `/c/[id]/party`,
      `/c/[id]/settings`. The header switches to them when signed in.
- [x] 🤖 4.7 Generate: signed in, previews are built on the server with the campaign's families
      and history, "Save town" saves to the campaign, and changing an unsaved town saves it first.
- [x] 🤖 4.8 Import a backup file (`src/lib/server/importer.ts`), tested with a backup made by
      the browser-only app's Export.

### Phase 5: Parties and tracking

- [x] 🤖 5.1 Parties: create, rename, delete, and pick the one pages show (Campaign → Parties)
- [x] 🤖 5.2 Party actions: visit, standing, keeper note, rumour told, buy/undo, order/collect/
      cancel, party is here
- [x] 🤖 5.3 Rerolls keep any keeper a party has met and any rumour a party has heard
- [x] 🤖 5.4 Party page from the server; "bought" comes from the purchase ledger, so it's this
      party's alone and survives restocks

### Phase 6: Player view

- [x] 🤖 6.1 Player link per party: make, replace (cuts off the old link), turn off. A link is
      open for 12 hours after it's made or reopened (Settings → "Reopen for 12 hours", same
      link), so it can't be watched between sessions and pages left open stop listening; a
      closed link answers 410 and open pages stop on their own when it closes.
- [x] 🤖 6.2 `src/lib/server/player.ts` builds what players see from scratch. A test checks
      quirks, bargaining, notes, untold rumours, rumour truth and unvisited shops never appear.
- [x] 🤖 6.3 `/play/[token]`: where the party is, towns they know, shops they've visited with
      stock at _their_ prices, rumours heard, orders, purchases, "Where can we buy…?".
- [x] 🧑 6.4 Supabase Realtime: nothing to set up (step 7 of "Setting up Supabase")
- [x] 🤖 6.5 Every change players could see sends a "changed" broadcast on the campaign's
      channel after responding (`src/lib/server/realtime.ts`), naming the town (or none, for
      changes across the campaign) and a sequence number, never what changed. Open player pages
      fetch just that town, at most once every two seconds, and show "live"; players asking about
      the same change share one read (CDN and a short in-memory memo). Without Realtime they
      check once a minute while on screen. Tested end to end against a stand-in Realtime server
      with the real supabase-js.

**Milestone:** players follow along on their phones while you run the session.

### Known gaps and things to watch

- **Free-plan limits.** See [COSTS.md](COSTS.md). The first one a busy app would reach is
  Supabase's 5 GB of database transfer a month (~400 sessions); it shows where the transfer
  goes and what's left to cut before paying.
- **Shop cards count every party's sales.** On a town's page, "left" and the card's bought list
  use the shop's shared sold count (since the last restock). The Party page and player view use
  each party's own purchases. Only matters with two or more parties.
- **Signed-out pages are still the browser-only app** (localStorage), so you can compare while
  testing. At cutover, decide whether signed-out people keep it or get just the generator.
- **Pages render in the browser** (`ssr = false`), as before. A missing town still shows a 404
  page; the status code is on the data request rather than the page itself.
- **Order dates** are the UTC day the order was placed.

### Phase 7: Cutover

- [x] 🤖 7.1 README and this plan updated; the GitHub Pages workflow replaced by checks only
      (type-check, unit tests, formatting)
- ~~7.2 A banner on the old site pointing to the new one~~ Not needed: the old site was a day old.
- [x] 🧑 7.3 Vercel's production branch switched to `main` (the domain is already on Vercel)
- [x] 🤖 7.4 `main` brought up to this branch (a fast-forward: `main` had nothing new)

### Later

- ~~In-game calendar: "Advance time" makes orders ready and restocks shops~~ Done (December 2026):
  `src/lib/calendar.ts`, `src/lib/server/calendar.ts` and the Calendar page. Signed-in campaigns
  only; the browser-only app has no date.
- Activity log for session recaps (and undo). The calendar's journal covers the recap (it dates
  what the party does); undo is still to do.
- Calendar: weather or "region conditions" that change stock and prices for a while; rumours that
  go stale; the DM's own calendar (month names and lengths)
- Campaign homebrew items the generator can stock
- One family running several shop types (temples, stables, rival inns)
- Player accounts (invites), player notes and wishlists
