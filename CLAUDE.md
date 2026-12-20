# CLAUDE.md

A Discord bot, written in TypeScript and run with Bun. It watches the cheapest sell offer and stock of the TF2 **Tour of Duty Ticket** (craftable and non-craftable) on several marketplaces, counts the tickets in one public Steam inventory (zell), and announces new items that arrive in that inventory and in the other accounts listed in `INVENTORY_WATCH_STEAM_IDS`. Data lives in PostgreSQL through Prisma 7. Users see it in [README.md](README.md). This file is for agents working on the code.

## This repository is public

Anything committed is published. Never commit:

- `.env` or any real value of a variable in `.env.example` (`DISCORD_BOT_TOKEN`, `BPTF_ACCESS_TOKEN`, `MANNCO_API_KEY`, `DATABASE_URL`).
- Discord webhook URLs, bot tokens, server or channel ids used for testing.
- Personal details of the maintainer, such as an email address.

Put test scripts and webhook calls in a scratch directory outside the repo, and pass secrets through environment variables. Before you commit, run `git diff --cached` and check for tokens and URLs. `.gitignore` already excludes `.env`, `.env.*` (except `.env.example`), `node_modules/` and `src/generated/`.

Public facts that are fine in code: zell's SteamID64 `76561198373959881`, the second watched account's SteamID64 `76561198797390137` (added on request), the `steamcommunity.com/id/zell_3` profile URL, and marketplace URLs.

## Commands

```sh
bun install          # also runs prisma generate into src/generated/ (gitignored)
bun test             # every *.test.ts, no database needed
bun run typecheck    # tsc --noEmit
bun run db:migrate   # prisma migrate dev; needs DATABASE_URL
bun run dev          # watch mode; needs DATABASE_URL
```

Without a database, write a migration by hand in `prisma/migrations/<timestamp>_<name>/migration.sql` in the same style as the others, then run `bunx prisma generate` to update the client.

Deployment is `docker compose up -d --build`. The container runs `prisma migrate deploy` and then `src/index.ts`.

## Layout

| File | Role |
|---|---|
| `src/index.ts` | Wiring: config, sources, the zell new-item watcher, monitor, bot, history pruning, API. |
| `src/config.ts` | Reads `.env`. Every platform has `<P>_ENABLED` and `<P>_POLL_INTERVAL_SECONDS` with a minimum set by the site's rate limit. |
| `src/items.ts` | The two tracked tickets (`ItemId` is `craftable` or `non-craftable`). |
| `src/price.ts` | `Price` (usd, thb, or ref as keys and metal), `Quote` (price and stock), comparing and formatting. |
| `src/changes.ts` | Whether a quote changed, and whether a change is announced. Stock drops at the same price and listing or unlisting are recorded but not announced. |
| `src/monitor.ts` | Polls each `Source` on its own loop, keeps the last observation, saves changes, and calls `onChanges`. Stores the next poll time so a restart respects rate limits. Honours `RateLimitedError.retryAfterMs`. |
| `src/db.ts` | Prisma client and stores: `MonitorStore` (price history, next polls), `TokenStore` (Mannco JWT), `WatermarkStore` (new-item watermark), `pruneHistory`. |
| `src/http.ts` | `request` and `getJson`: a 15 s timeout, a fixed User-Agent, `429` becomes `RateLimitedError`, other errors become `HttpError`. The `label` argument names the call in errors so URLs with tokens never reach logs. |
| `src/bot.ts` | discord.js client. `/setup` (Manage Channels) stores the update channel for each server. `/mvm` shows recorded prices, private by default, with a 1 minute cooldown per user when public. `notify` posts embeds to every configured channel, 10 per message. |
| `src/embeds.ts` | Embeds for price or stock changes and for `/mvm`. |
| `src/new-items.ts` | Finds and announces new items in a Steam inventory. See below. |
| `src/showcase.ts` | The showcase.tf 3D preview link for a cosmetic or unusual taunt, and the effect list it needs. |
| `src/api.ts` | Elysia API on port 3000, which is not published: `/prices`, `/prices/:item`, `/sources`, `/health`. |
| `src/sources/source.ts` | The `Source` interface every platform implements, and `faviconUrl`. |
| `src/sources/*.ts` | One file per platform: `bptf`, `mannco`, `stn`, `merchant`, `quicksell`, `chuni`, `steam-inventory`. |

### Adding a price platform

1. Add `src/sources/<name>.ts` that returns a `Source`, and match the tickets by exact name.
2. Add `<name>: platform("<NAME>", default, minimum)` in `config.ts`, add it to the `sources` list in `index.ts`, and document it in `.env.example` and the README tables.
3. Add a test with a recorded response shape. Don't make network calls in tests.

## The Steam inventory (zell)

`src/sources/steam-inventory.ts` reads `https://steamcommunity.com/inventory/<steamId>/440/2` in pages of 2,000 items. Steam rate limits this endpoint hard and often answers `429` for minutes, so the minimum interval is 60 s and the default is 300 s. `inventoryItems(pages)` joins each asset to its description by `classid:instanceid`. The source counts only tradable tickets (`tradable === 1`). Craftability comes from the "Not Usable in Crafting" line. `fetchInventory` does the paging. `createSteamProfile` reads the avatar and Steam name from `?xml=1`, at most once a day; the source's logo is that avatar. `pollInventory` reads an inventory on its own timer, for accounts without a ticket source, and waits out a `429`.

The optional `onInventory` callback gets every complete inventory read. The new-item watcher uses it, so it never makes its own request to Steam. Its errors are logged and never fail the ticket count.

## New-item announcements (`src/new-items.ts`)

- **New means a higher asset id.** TF2 item ids only grow. `InventoryWatermark` stores the highest asset id seen for each source. On the first run, the watermark is set and nothing is announced. The watermark is saved before anything is posted, so a failed save posts nothing and retries on the next check, and a restart never posts an item twice. Trades and tool changes (Name Tag, paint, Strange Part) also create new ids, so those items are announced too.
- **Groups**, checked in this order in `classify`:
  1. `unusual`: Quality tag `Unusual` (this includes Unusualifiers, Type tag `Unusualifier`), except the names in `IGNORED_UNUSUALS` (the Horseless Headless Horsemann's Headtaker, which is always Unusual). The effect comes from the `★ Unusual Effect: <name>` line.
  2. `strange-part`: the name starts with `Strange Part:` or `Strange Cosmetic Part:`.
  3. `cosmetic`: Type tag `Cosmetic`, any other quality.
  4. `strange-weapon`: Quality tag `Strange`, or a `type` string starting with `Strange ` (for Strange Genuine and Strange Vintage), and a Type tag for a weapon, PDA or building.
- The posts' author line is `<Steam name>'s inventory` with the account's profile picture. Both come from the profile's `?xml=1` page (`parseSteamName`, `parseAvatarUrl`), re-read once a day; the name falls back to `zell` (or `Steam` for other accounts) until it loads.
- Items that are tradable now or on a trade hold are announced. A trade hold is read from the `Tradable After: <date> (<time>) GMT` line. Items that can never be traded (`tradable: 0` and no such line, such as achievement items) are skipped. The embed shows a Tradable field only for a trade hold. Its footer is `มันเปิดกล่องอีกแล้ว`; price embeds keep `time to gambling`.
- It is not a `Source`, so it never appears in `/mvm`, `/prices` or `PriceRecord`. It only posts through `bot.notify`.
- The image is `https://community.steamstatic.com/economy/image/<icon_url_large>/360fx360f`. The embed colour is the quality's `name_color`.
- **showcase.tf link** (`src/showcase.ts`): every cosmetic gets a link; without an effect it is `?class=<class>&cosmetic1=<defindex>` in a Preview field. An unusual cosmetic's Effect field links to `https://showcase.tf/?class=<class>&cosmetic1=<defindex>&effect1=<effect id>`. A taunt uses `taunt=<defindex>&tauntEffect=<id>`. The defindex comes from the `itemredirect.php?id=` wiki link in `actions`, and the class from the first Class tag, lowercased. Steam gives only the effect name, so the id comes from `https://showcase.tf/unusual-effects` (`{ effects: [{ id, name, category }] }`), read at most once a day and only when an unusual is announced. The first id wins, which is RED for team-coloured effects. The site's firewall answers 403 unless the User-Agent starts with `Mozilla/5.0`, so this request sends `Mozilla/5.0 (compatible; tour-of-duty-price/0.1)`. Only Type `Cosmetic` and `Taunt*` get a link, so an Unusualifier (its defindex is the tool's, not the taunt's) gets none. If the list fails or lacks the effect, an unusual gets no link rather than a preview without its effect. Paint and style are not passed.
- **Accounts**: `INVENTORY_WATCH_STEAM_IDS` lists the SteamID64s to watch, comma-separated. `config.ts` checks each against `7656119` + 10 digits and drops repeats; empty watches none. In `index.ts`, zell's id uses the ticket source's `onInventory` while `ZELL_ENABLED=true`. Every other id, and zell's while that is off, is read by `pollInventory` every `INVENTORY_WATCH_POLL_INTERVAL_SECONDS` (default 300, minimum 60). The watermark key is `zell` for zell and `steam-<SteamID64>` for the rest; changing a key restarts that account from scratch, silently. `newItemWatcher` in `index.ts` builds the watcher for any account.
- Production runs on Coolify, which deploys on every push to `main`. Its env holds `INVENTORY_WATCH_STEAM_IDS=76561198373959881,76561198797390137` (zell, then the maintainer). A new required env var must be set in Coolify before the push that needs it.

## Conventions

- Code comments explain why, not what. Keep them short.
- User-facing text (README, Discord messages) uses plain, short sentences.
- Tests use `bun:test` and fake data shaped like the real responses. `src/monitor.test.ts` shows how to fake a `MonitorStore`.
- Commit messages are one imperative line, such as "Announce new items in zell's inventory".
