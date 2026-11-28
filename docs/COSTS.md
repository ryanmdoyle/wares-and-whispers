# What Wares & Whispers costs to run

**Short version: $0 a month for your own games, with room for a few dozen groups before
anything costs money.** The first limit you'd reach is Supabase's free database transfer
(about 90 three-hour sessions a month). The cheapest fixes at that point are making player
pages read less (see "Staying free for longer") or Supabase Pro at $25 a month.

Prices and allowances were checked on 28 November 2026 against the providers' pricing pages
and recent write-ups (sources at the end). They change, so check them before relying on
them.

## The setup

| Piece        | Service                                           | Plan  | Cost |
| ------------ | ------------------------------------------------- | ----- | ---- |
| App          | Vercel                                            | Hobby | $0   |
| Database     | Supabase Postgres                                 | Free  | $0   |
| Sign-in      | Supabase Auth (+ Discord/Google)                  | Free  | $0   |
| Live updates | Supabase Realtime                                 | Free  | $0   |
| Email        | Resend (sign-up and reset emails)                 | Free  | $0   |
| Address      | A subdomain of your own domain, or `*.vercel.app` | n/a   | $0   |
| Code         | GitHub                                            | Free  | $0   |

A new `.com` would be about $11 a year at Cloudflare's at-cost registrar. A subdomain of the
domain you already have there (say `wares.yourdomain.com`, a DNS record pointing at Vercel)
costs nothing.

## Why Vercel and not Cloudflare's free plan

Cloudflare's free Workers plan allows 10 ms of CPU per request (with a little slack for the
occasional overrun). Measured in this app:

| Request              | CPU       |
| -------------------- | --------- |
| Open a town page     | ~8 ms     |
| Player page          | ~3 ms     |
| Mark a shop visited  | ~17 ms    |
| Buy an item          | ~39 ms    |
| Reroll a shop        | ~30 ms    |
| Save a new town      | 90–140 ms |
| Restock a large city | ~125 ms   |

Most of that is Prisma, and on Workers a new Prisma client costs ~27 ms on every request,
because a Worker can't keep one between requests. Moving town-building into the browser
wouldn't be enough on its own: it would also take replacing Prisma with raw SQL across the
server code (raw SQL measured ~1 ms per request, 2–7 ms to save a whole town). That's a
rewrite, so the app runs on Vercel, where the free plan has a monthly CPU allowance instead
of a per-request one, and one Prisma client serves many requests.

Cloudflare is still supported: `DEPLOY_TARGET=cloudflare` builds for Workers. It needs the
**Workers Paid plan at $5 a month**, which is also the cheapest paid home for the app if Vercel
ever stops fitting.

## What a session uses

A three-hour session: you plus five players with the player link open. You open about 60
pages, preview 20 towns, save 5, and make about 165 changes (visits, sales, notes, rumours,
15 rerolls). Each change pings the five player pages, which refresh (no more than once every
two seconds), plus a backup check every 15 minutes.

| Allowance (per month)                    | Free amount     | One session uses                  | Sessions per month before the limit |
| ---------------------------------------- | --------------- | --------------------------------- | ----------------------------------- |
| Supabase database transfer (egress)      | 5 GB            | ~56 MB                            | **~90**                             |
| Vercel function requests                 | 1,000,000       | ~800                              | ~1,200                              |
| Vercel active CPU                        | 4 hours         | ~10 seconds                       | ~1,400                              |
| Supabase Realtime messages               | 2,000,000       | ~1,000                            | ~2,000                              |
| Supabase Realtime connections at once    | 200             | 5 per table                       | ~40 tables at the same moment       |
| Supabase database size                   | 500 MB          | ~25 KB per saved town             | ~20,000 towns                       |
| Supabase sign-ins (monthly active users) | 50,000          | DMs only (players don't sign in)  | 50,000 DMs                          |
| Resend email                             | 3,000 (100/day) | sign-up and password-reset emails | plenty                              |

Where the database transfer goes in a session: about 12 MB for the DM (a change reads its
town twice, ~52 KB; a reroll ~82 KB; a page ~27 KB) and about 44 MB for player pages (each
refresh reads the party's known towns, ~79 KB for six towns).

Static files (scripts, styles, images) come from Vercel's CDN and don't count as function
requests.

## What happens at a limit

- **Vercel Hobby** never bills you. If a limit is hit, that feature stops until 30 days have
  passed, so a busy month could take the app offline until the next one. The step up is Vercel
  Pro at $20 a month, or Cloudflare Workers Paid at $5 a month (already supported).
- **Supabase Free** gives a grace period and an email, then restricts the project until the next
  billing cycle. The step up is Pro at $25 a month: no pausing, 8 GB database, 250 GB
  transfer, 100,000 sign-ins, 5 million Realtime messages, daily backups.
- **Resend Free** stops sending for the day at 100 emails. Sign-in with Discord or Google sends
  no email at all.

## Two catches with the free plans

1. **Supabase pauses free projects after a week without database activity.** A paused project
   is restored from the dashboard (data isn't lost), but the app is down until then.
   `vercel.json` has a daily Vercel cron that opens `/api/health`, which reads the database,
   so the project never sits idle. Free Hobby crons run once a day, which is enough.
2. **Vercel Hobby is for non-commercial use.** Vercel's fair-use rules allow asking for
   donations, so a Patreon or "buy me a coffee" that just helps cover hosting fits. If patrons
   get paid perks (premium features, say), that's closer to commercial: move to Cloudflare
   Workers Paid ($5) or Vercel Pro ($20) then.

## Staying free for longer

In rough order of how much database transfer they'd save, none needed yet:

- **Only refresh players who can see the change.** Put the changed town's id in the ping, and
  player pages skip refreshes for towns their party doesn't know. Prep work on other towns
  would then cost nothing.
- **Send players a difference instead of the whole view.** A sale would send one item's new
  count, not the party's whole known world.
- **Read less per change.** Changes reload the town after writing; building the answer from
  what was just written would halve each change's reads.
- **Cache the player view** for a few seconds, so five players refreshing together cost one
  read.

## Sources

- Cloudflare Workers [limits](https://developers.cloudflare.com/workers/platform/limits/) and
  [pricing](https://developers.cloudflare.com/workers/platform/pricing/);
  [Hyperdrive pricing](https://developers.cloudflare.com/hyperdrive/platform/pricing/);
  [Error 1102](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1102/)
- [Vercel Hobby plan](https://vercel.com/docs/plans/hobby) and [limits](https://vercel.com/docs/limits);
  [Is Vercel free? Hobby limits and the commercial clause](https://justinmckelvey.com/blog/is-vercel-free)
- [Supabase pricing](https://supabase.com/pricing),
  [Realtime limits](https://supabase.com/docs/guides/realtime/limits),
  [Realtime pricing](https://supabase.com/docs/guides/realtime/pricing),
  [Project pausing](https://supabase.com/docs/guides/platform/free-project-pausing),
  [Broadcast](https://supabase.com/docs/guides/realtime/broadcast)
- [Resend pricing](https://resend.com/pricing)
- [Cloudflare Registrar .com price](https://actualdatabase.com/domain-price-per-year/)
- [Netlify credit-based plans](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/)
  and [Deno Deploy pricing](https://deno.com/deploy/pricing) were also considered: Netlify's free
  plan meters functions against a small credit pool, and Deno Deploy was reported to be winding
  down.
