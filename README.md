# Family

The family planner: one web app for the house, at **https://family.home.tbraz.pt** (on the LAN or over Tailscale; http://family.lan redirects there).
Install it on a phone with *Share → Add to Home Screen*.

## Stack

| Part | Choice |
|---|---|
| Web | React 19 + Vite (TypeScript), in `web/` |
| API | Hono on Node 22, in `server/`; the same process serves the built web app |
| Database | Postgres 17 via Drizzle ORM; schema in `server/schema.ts`, migrations in `drizzle/` (run on start) |
| Shared types | `shared/` (imported by both sides) |
| Deploy | `docker-compose.yml` (app + db) → Coolify on the home server |

## Features (v0.2)

- **Calendar**: week agenda or month grid (tap a day for its list), coloured by person, person filter, events with type, participants, driver,
  "bring" checklist, repeats (weekly / every 2 weeks / monthly / yearly, with an end date and skipped dates).
- **To-dos** ("sign the permission slip by Friday"): a title, a due date and who it's for. Shown on the due day
  (and on today once late); anyone can tick them off, and ticked ones drop off the next day. The "To-dos" switch
  next to Week/Month hides them on that device. Add one from the Add button → To-do.
- **Family**: members with colour, role and birthday (birthdays show up every year with the age).
- **Health** tab (parents only, your own; turned on per person): **today's rings** (water, supplements, workout) round
  the streak, one **Workout** button (LIIFT MORE or a photo of what you did, in a sheet), **water** in a glass that
  fills (+250 / +500 ml, default 2.5 L target), **supplements** as coloured pills ticked off per time. (Weight is
  kept from the bot and the scale sync; no manual weight card.) With their own chat with the bot picked under Plan & settings: a private Telegram message at each supplement
  time with a **Taken** button, and logging by message — `82.4` (weight), `água 500` / `água` (a 250 ml glass),
  `undo`. **Workouts: LIIFT MORE** (started under Plan & settings) as a sequence of its 40 workouts, not dates: the card
  shows the one up next (skip a day and it waits, train every day and it moves on), **Play** / **On the TV** from the
  Jellyfin library *Workouts* (`\\media.lan\fitness`, files named `Week N Day M - …`), the weight per set for that
  week's exercises (the program's tracker; last time's next to each), **Done** / **Skip** / **Pick another** (the 8 × 5
  grid). **Workouts from a photo** (Catarina's CrossFit plan from the coach): uploading the photo marks that day's
  workout, Claude reads the plan off it (warm-up / strength / WOD), the score can be added after; the photo is kept.
  After **3 days** with no workout (photo or program) a private Telegram nudge at 19:00, at most every other day.
  A **progress calendar**: each day coloured by the daily goals met (water target, all supplements: green all, amber
  some, red none), a dumbbell on workout days, the streak of all-green days; tap a day for its numbers.
  Everyone sees only their own Health tab. **Watch & scale** (Pixel Watch via Fitbit, Renpho): the phone's Health
  Connect data comes in through the **HC Webhook** app (Play Store) posting to `POST /api/hc` with the person's key in
  `X-Family-Key` (made under Plan & settings); records are stored once by Health Connect id (edits replace, deletions
  remove). The app only pushes the last 48 h: older history is read once from its local server on the home Wi-Fi
  (`http://<phone>:8787/?days=N`, Plan & settings → Import). Shown: **Body** (latest weigh-in, Renpho-style tiles:
  BMI, body fat with ACE ranges, fat/lean/bone mass, BMR; weight over 120 days) and **From the watch** (steps, active
  kcal, resting HR, HRV, last night's sleep with stages); workouts get the watch's minutes / avg HR / kcal (the session
  ending near "Done", or the photo's day).
- **Blood pressure log** (per adult, turned on from their profile; only signed-in parents can see it): type the two
  numbers straight through, tap tags (forgot meds, after training…), save. The heart next to your picture opens it.
  Or message the bot privately: `128/82 after training` (`undo` removes it). "Open report" gives a printable page for
  the doctor: averages (morning/evening), a chart with the 135/85 lines, how each tag compares, and every reading.
- **Portuguese holidays** (incl. Carnival and Almada's São João) and the **public school calendar**
  (`shared/school-calendar.ts`, update it each summer from the new Despacho).
- **Parents sign in** (first sign-in sets the password); everyone else can look and tick "bring" items and to-dos.
- **Money** tab (parents only), read from a self-hosted Actual Budget (`ACTUAL_SERVER_URL`, `ACTUAL_PASSWORD`,
  `ACTUAL_SYNC_ID`; optional `ACTUAL_COMPANY_SYNC_ID` for a second budget only `ACTUAL_COMPANY_VIEWERS` see, default Tiago).
  Available balance first, then spending this month vs. usual, by category group (tap for categories and transactions),
  what came in, and transactions tagged `#review`: pick a category (or "Looks fine") and the tag comes out, in Actual. Reads Actual every 20 min and asks it to sync the banks at 07:00, 13:00 and 19:00
  (`ACTUAL_BANK_SYNC=off` to stop). Swipe to change month.
- **Savings aren't spending** (Money tab): categories in a group with "Poupança" or "Invest" in its name (the
  monthly PPR plan…) don't count in the month's spending or the usual; the Spent card shows "+ € into savings &
  investments" and opens the list. Transfers to the investment accounts never counted.
- **Money that isn't ours** (Money tab): categories in an `A receber` group (or named "Reembolso…") are paid for
  someone else and come back; categories in an `A entregar` group are someone else's money passing through (raffle
  tickets sold, a collection) until it's handed over. Neither counts as income or spending; the balance card shows
  "+ € to come back" and "− € to hand over".
- **Three levels of categories** on the Money tab, by name: a group called `Casa / Energia` sits under **Casa** in
  the donut (tap Casa → Energia → its categories). Groups without a `/` stay on their own; colours go by the top level.
- **Bills & subscriptions** (Money tab, family budget): payments to the same payee in 3 of the last 4 months around
  the same day for a similar amount (or twice a year apart) are bills. The card shows what's still to come this month,
  a price change ("Vodafone €39.90 → €44.90") and a bill that didn't show up; tap for the list, "Not a bill", or to
  track a payee it missed. Price changes and missing bills also go to Tiago on Telegram, once each.
- **Quiet-failure warnings** on Telegram: a document with a "valid until" date gets a message 90, 30 and 7 days ahead
  and when it expires (family chats); a bank-linked account in Actual that hasn't synced for 36 h, or whose sync
  failed, gets a daily message to Tiago (the bank link probably expired).
- **Ethereum at today's value** (`ETH_ADDRESS`, the public address only; `ETH_ACCOUNT`, default "Ethereum"): once a
  day the ETH balance × the euro price (CoinGecko) is written into that off-budget account in Actual as a
  "Market value" adjustment.
- **Funds, ETFs and shares at today's value** (Money tab → Savings → *Update values*): per Actual account, ISINs or
  Yahoo symbols in euros with their units, plus cash. From 08:00 each day, and right after saving, units × the price
  from Yahoo Finance is written into that account in Actual. Update the units when you buy or sell. (`HOLDINGS` in the
  environment, e.g. `DEGIRO=VWCE.DE:120,cash:250; …`, is only used until the list is saved from the app.)
- **Docs** tab (parents only), backed by Paperless-ngx (`PAPERLESS_URL`, `PAPERLESS_TOKEN`; optional
  `PAPERLESS_PUBLIC_URL` for browser links and `PAPERLESS_INBOX_TAG`, default "inbox"). Full-text search with the
  matches highlighted, filters by type, correspondent and tag; each document can be previewed, viewed, downloaded or
  opened in Paperless. The **Inbox** lists what's still tagged inbox: fix the tags if needed (Paperless's suggestions
  are one tap away) and **Approve** takes the inbox tag off. A **company expense** (tag `Expense` or one under it) also
  gets its date and amount: the fields open by themselves when the QR code wasn't read (no `Amount`, or tagged
  `Date missing`); saving sets the date, `Period` and `Amount` and takes `Date missing` off. Nothing else is changed
  from the app, and nothing is added. The token stays on the server; files go through the app. (This replaced the fridge notes tab.)
- **Entertainment** tab ("Watch", parents only): films and series that are out **digitally** (TMDB release type 4,
  US dates: when they show up online) in the last 45 days, coming in the next 90, or popular this week; TV by season
  premiere. Genre chips, a poster grid that loads as you scroll, and a badge for what's in the library, downloading or
  wanted. Tap a poster for the trailer (loaded only when tapped), cast, ratings and what to do: **Get it** (Radarr /
  Sonarr look for it now; series: whole, latest season or only new episodes), **Want it** (not out yet: it downloads
  by itself when it is), **Play on TV** (Jellyfin must be open on the TV) or open it in Jellyfin, and **Delete** (with
  the files). **My list**: downloading, wanted and recently added. Wanted films that are out but still missing get a
  Radarr search once a day. When Radarr/Sonarr import something, Jellyfin rescans and the family gets a Telegram
  with the poster ("4 new episodes" when a season comes in together). A line at the top says what's wrong (no key,
  Radarr down, an indexer failing, a disk filling up…). Settings, all optional:
  - `TMDB_TOKEN` (v4 API Read Access Token) or `TMDB_API_KEY` (v3); `OMDB_API_KEY` adds IMDb / Rotten Tomatoes /
    Metacritic scores.
  - `RADARR_URL`, `RADARR_API_KEY`, `SONARR_URL`, `SONARR_API_KEY`; `RADARR_PROFILE_ID` / `SONARR_PROFILE_ID` (quality
    profile, default 4 = HD-1080p). Root folders are read from Radarr/Sonarr.
  - `JELLYFIN_URL`, `JELLYFIN_API_KEY` (sent as `Authorization: MediaBrowser Token="…"`), `JELLYFIN_PUBLIC_URL` (for
    links in the browser; default `JELLYFIN_URL`).
  - `ARR_WEBHOOK_TOKEN`: in Radarr and Sonarr, Settings → Connect → Webhook, "On File Import", POST to
    `https://family.home.tbraz.pt/api/hooks/arr?token=<ARR_WEBHOOK_TOKEN>` (or `http://family.lan/api/hooks/arr?token=…`).
- **Tap someone** for their profile. Parents also see their documents (Cartão de Cidadão, NIF, NISS, utente, passport,
  driving licence…) with copy buttons, expiry warnings and a link to the scan in Paperless. Served only to signed-in parents.
- **Telegram** (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`): 07:30 "today" message, 20:00 "tomorrow" message with
  what to bring, both with open to-dos (late, or due within three days), Sunday 19:00 week ahead (day messages only
  when something is on). `POST /api/digest?kind=today|tomorrow|week` sends one now.
  Use a bot just for the family (the app reads its incoming messages to find who tapped Start). Every message goes to
  each chat in `TELEGRAM_CHAT_ID` (optional, comma-separated) plus the people added on the Family page's Telegram card
  (they open the bot and tap Start, then a parent taps Add).
- **Photo or sentence → event** (`ANTHROPIC_API_KEY`): Claude fills the form; the parent confirms.
- **Google Calendar** (key pasted on the Family page, or `GOOGLE_SERVICE_ACCOUNT`): a shared "Family" calendar owned by a service account,
  shared with each parent's Google address; app events are pushed, events added in Google are pulled in.

One container for the app plus one for Postgres. When the app grows, add feature folders under
`server/` and `web/src/`; nothing about the layout needs to change.

## Develop

```sh
npm install
docker run -d --name family-db -p 5432:5432 -e POSTGRES_USER=family -e POSTGRES_PASSWORD=family -e POSTGRES_DB=family postgres:17-alpine
DATABASE_URL=postgres://family:family@localhost:5432/family npm run dev   # web on :5173, API on :3000
```

Changing the schema: edit `server/schema.ts`, then `npm run db:generate -- --name <what>` and commit the new file in `drizzle/`.

Checks (also run by GitHub Actions on every push): `npm run typecheck && npm test && npm run build`.

## Deploy

Push to `main`. The home server checks GitHub every minute, deploys through Coolify, verifies
`/api/health` reports the new commit, and sends a Telegram message (🚀 or ❌).

`GET /api/health` → `{ ok, version, commit, db }`. The version and commit also show in the page footer.
