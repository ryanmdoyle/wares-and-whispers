# What Wares & Whispers costs to run

**Short version: $0 a month for your own games, with room for roughly 90 groups playing
weekly before anything costs money.** The first limit you'd reach is Supabase's free database
transfer (about 400 three-hour sessions a month). The next fixes at that point are in "If it
gets close", or Supabase Pro at $25 a month.

Prices and allowances were checked on 28 November 2026 against the providers' pricing pages
and recent write-ups (sources at the end). They change, so check them before relying on
them.

## The setup

| Piece        | Service                                           | Plan  | Cost |
| ------------ | ------------------------------------------------- | ----- | ---- |
| App          | Vercel                                            | Hobby | $0   |
| Database     | Supabase Postgres                                 | Free  | $0   |
| Sign-in      | Supabase Auth (email; Discord/Google optional)    | Free  | $0   |
| Live updates | Supabase Realtime                                 | Free  | $0   |
| Email        | Resend (sign-up and reset emails)                 | Free  | $0   |
| Address      | A subdomain of your own domain, or `*.vercel.app` | n/a   | $0   |
| Code         | GitHub                                            | Free  | $0   |

SendGrid, if you use it for email instead of Resend, has had no free plan since 2025: a 60-day
trial at 100 emails a day, then $19.95 a month.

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
15 rerolls). Each change players could see sends one ping naming the town; player pages that
know that town fetch just that town (no more than once every two seconds), and the five of them
share one database read. Nothing polls while live updates are connected.

| Allowance (per month)                     | Free amount     | One session uses                    | Sessions per month before the limit |
| ----------------------------------------- | --------------- | ----------------------------------- | ----------------------------------- |
| Supabase database transfer (egress)       | 5 GB            | ~12 MB (~20 MB at worst)            | **~400** (~250 at worst)            |
| Vercel edge requests (pages, data, files) | 1,000,000       | ~1,200                              | ~800                                |
| Vercel function requests                  | 1,000,000       | ~1,000 (fewer when the CDN answers) | ~1,000                              |
| Vercel active CPU                         | 4 hours         | ~10 seconds                         | ~1,400                              |
| Supabase Realtime messages                | 2,000,000       | ~1,000                              | ~2,000                              |
| Supabase Realtime connections at once     | 200             | 5 per table                         | ~40 tables at the same moment       |
| Supabase database size                    | 500 MB          | ~25 KB per saved town               | ~20,000 towns                       |
| Supabase sign-ins (monthly active users)  | 50,000          | DMs only (players don't sign in)    | 50,000 DMs                          |
| Resend email                              | 3,000 (100/day) | sign-up and password-reset emails   | plenty                              |

Static files (scripts, styles, images) come from Vercel's CDN: they count as edge requests,
not function requests, and browsers keep them after the first visit.

### Where the database transfer goes

Measured as bytes read from Postgres, in a campaign with 40 saved towns where the party knows
six:

| Request                                       | Before | Now   |
| --------------------------------------------- | ------ | ----- |
| Open a town page                              | 27 KB  | 27 KB |
| A change (visit, sale, note, standing…)       | 52 KB  | 30 KB |
| Reroll a shop                                 | 82 KB  | 80 KB |
| Saved towns list                              | 70 KB  | 8 KB  |
| Player: whole view (six towns)                | 79 KB  | 46 KB |
| Player: one town after a change there         | n/a    | 15 KB |
| Player: ping about a town the party can't see | 79 KB  | 1 KB  |

A session, before and now:

| Where                                 | Before     | Now                     |
| ------------------------------------- | ---------- | ----------------------- |
| Player pages refreshing after changes | ~40 MB     | ~2 MB (~10 MB at worst) |
| Player pages' backup checks           | ~5 MB      | none while live         |
| Player pages opening and reconnecting | (in above) | ~2 MB                   |
| DM's changes                          | ~8 MB      | ~6 MB                   |
| DM's pages, previews and saves        | ~4 MB      | ~2 MB                   |
| **Total**                             | **~56 MB** | **~12 MB**              |

"At worst" is if players never share a read: say each of the five lands on a different
server at the same moment.

What changed to get there:

- **Pings name the town.** Player pages fetch only that town (plus the lists of rumours,
  orders and purchases), not everything the party knows. A ping about a town the party can't
  see costs one tiny request, so prep work on other towns costs players nothing. The DM's own
  notes don't ping at all.
- **Players share one read per change.** Each ping carries a sequence number. The five players
  ask for the same address, so Vercel's CDN answers four of them (and the server remembers the
  answer for 30 seconds in case two arrive together).
- **Player pages read only what players see**: the shops the party has been to, not every
  shop in every town with its rumours and notes.
- **No checking while live.** The once-a-minute check runs only when live updates aren't
  connected, and only while the page is on screen. A reconnect (a phone waking up) fetches
  once.
- **Changes read the town once.** Most changes (visits, sales, notes, standing, rumours told,
  renames, stock edits) no longer read the town back after writing it; the answer is built
  from what was just written, and a test checks it matches a fresh read.
- **The saved towns list counts in Postgres** instead of reading every town to count its
  visits and rumours.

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

## If it gets close

None of these is needed yet. In rough order of what they'd save:

- **Write simple changes straight to their rows.** A visit or a sale still reads the whole
  town first (~27 KB) so the server can run the same code the browser runs. Updating just the
  rows it touches would be ~1 KB, cutting the DM's share by more than half, at the cost of a
  second version of each of those changes to keep in step.
- **Send players the difference.** A sale would send one item's new count instead of the
  town.
- **Supabase Pro** ($25 a month) raises database transfer to 250 GB.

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
- [Resend pricing](https://resend.com/pricing);
  [SendGrid's free plan retirement](https://www.twilio.com/en-us/changelog/sendgrid-free-plan)
- [Cloudflare Registrar .com price](https://actualdatabase.com/domain-price-per-year/)
- [Netlify credit-based plans](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/)
  and [Deno Deploy pricing](https://deno.com/deploy/pricing) were also considered: Netlify's free
  plan meters functions against a small credit pool, and Deno Deploy was reported to be winding
  down.
