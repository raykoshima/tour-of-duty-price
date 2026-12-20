# tour-of-duty-price

A Discord bot that watches the cheapest sell offer for the TF2 **Tour of Duty Ticket** and **Non-Craftable Tour of Duty Ticket** on six marketplaces, and counts the tradable tickets in one Steam inventory. It posts to each server's chosen channel when a price changes or a stock count rises, and keeps the price history in PostgreSQL. It also announces new items that arrive in that Steam inventory.

| Platform | Price | Stock | Data source | Credential |
|---|---|---|---|---|
| backpack.tf | ref | no | Classifieds snapshot API | Third Party Access Token |
| Mannco.store | USD | yes | Official API | API key |
| STN Trading | ref | yes | Item page | none |
| Merchant.tf | USD | yes | The site's inventory API | none |
| Quicksell.store | ref | yes | The site's trade inventory API | none |
| Chuni (tf2.chuni.ai) | THB | yes | The shop's item API | none |
| คลังคุณ zell (tradable) | no | yes | A public Steam inventory, tradable tickets only | none |

## Commands

| Command | Who | What it does |
|---|---|---|
| `/setup channel:` | Members with **Manage Channels** | Sets the channel that receives price and stock changes in this server. Run it again to change the channel. |
| `/mvm` | Everyone | Shows the latest recorded price and stock of both tickets on every platform. It never requests the platforms. The reply is visible only to you and has no limit. `/mvm public:True` shows it to everyone in the channel, and each user can do that once a minute. |

Each change message shows the platform with its logo, the ticket, and separate **Price** and **Stock** fields. It is green when the ticket got cheaper, or when stock rose at the same price. It is red when the ticket got more expensive.

A stock drop at the same price is not posted, and neither is a ticket going unlisted or being listed again. Those changes are still saved, so `/mvm` and the API show the current stock.

## New items in watched inventories

The bot watches two Steam inventories for new items: zell's, and [one more account](https://steamcommunity.com/profiles/76561198797390137). Each time it reads an inventory, it looks for items that arrived since the last read. Items that can be traded now or after a trade hold are announced. Items that can never be traded, such as achievement items, are not. It posts one message per new item in these groups:

| Group | Which items | Shown |
|---|---|---|
| New Unusual | Every Unusual-quality item and Unusualifier, except the Horseless Headless Horsemann's Headtaker | The unusual effect, linked to a 3D preview on [showcase.tf](https://showcase.tf/) for cosmetics and taunts (not Unusualifiers) |
| New Strange Part | Strange Parts and Strange Cosmetic Parts | |
| New Cosmetic | Cosmetics of every other quality, such as Unique, Strange, Genuine and Haunted | A link to a 3D preview on showcase.tf |
| New Strange Weapon | Strange weapons of every slot, including Strange Genuine and Strange Vintage | |

Each message shows the account's Steam name and picture as "{name}'s inventory", then the item's picture, its quality, and, for an item on a trade hold, when the hold ends. It goes to the same channel as the price changes. These messages are not part of `/mvm`.

TF2 item ids only grow, so the bot stores the highest id it has seen and treats any higher id as new. Items held when the check first runs are not announced. zell's check reuses the ticket count's request, so it adds no requests to Steam. The other account has no ticket count, so the bot reads it on its own timer, every `OTHER_INVENTORIES_POLL_INTERVAL_SECONDS`. To watch more accounts, add them to `OTHER_INVENTORIES` in `src/index.ts`.

## Set up

1. Create a bot at <https://discord.com/developers/applications>, copy its token, and invite it with the `bot` and `applications.commands` scopes.
2. Create a PostgreSQL database.
3. Copy the example config and fill it in:

   ```sh
   cp .env.example .env
   ```

4. Start the bot:

   ```sh
   docker compose up -d --build
   ```

   On every start it applies pending database migrations, then connects to Discord.

5. In your server, run `/setup` and pick a channel.

After you edit `.env`, apply it with `docker compose up -d`. After you change the code, run `docker compose up -d --build`. Check the logs with `docker compose logs -f`.

## Configuration

All settings live in `.env`. See [`.env.example`](.env.example) for every option.

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | required | PostgreSQL connection string, such as `postgresql://user:password@host:5432/db`. |
| `DISCORD_BOT_TOKEN` | empty | Bot token. Without it, changes are only recorded and logged. |
| `<PLATFORM>_ENABLED` | `true` | Turn a platform on or off. `<PLATFORM>` is `BPTF`, `MANNCO`, `STN`, `MERCHANT`, `QUICKSELL`, `CHUNI` or `ZELL`. |
| `<PLATFORM>_POLL_INTERVAL_SECONDS` | 30, 10, 400, 10, 10, 10, 300 | Seconds between checks. |
| `BPTF_ACCESS_TOKEN` | empty | Required while backpack.tf is enabled. Get it from <https://backpack.tf/connections>. |
| `MANNCO_API_KEY` | empty | Required while Mannco.store is enabled. Get it from your Mannco.store account settings. |
| `ZELL_NEW_ITEMS_ENABLED` | `true` | Announce new items in zell's inventory. Works only while `ZELL_ENABLED=true`. |
| `OTHER_INVENTORIES_ENABLED` | `true` | Announce new items in the other watched accounts. |
| `OTHER_INVENTORIES_POLL_INTERVAL_SECONDS` | 300 | Seconds between reads of each other account. Minimum 60, because Steam limits inventory requests hard. |

The minimum poll intervals follow each site's rate limit:

| Platform | Minimum | Reason |
|---|---|---|
| backpack.tf | 10 s | Allows only short bursts. A check makes 2 requests. |
| Mannco.store | 5 s | 60 listing requests per minute. A check makes 4 requests. |
| STN Trading | 360 s | 20 requests per hour per IP. A check makes 2 requests. |
| Merchant.tf | 5 s | A check makes 1 request. |
| Quicksell.store | 5 s | A check makes 1 request per 80 units in stock. |
| Chuni | 5 s | A check makes 1 request. |
| คลังคุณ zell (tradable) | 60 s | Steam limits inventory requests hard. A check makes 1 request per 2,000 items in the inventory. |

When a site answers `429 Too Many Requests`, the bot waits as long as the site asks before it tries again.

Mannco.store limits logins tightly. The bot logs in once, stores the token in the database, and reuses it across restarts. It logs in again only when Mannco.store rejects the token.

## Database

| Table | Contents |
|---|---|
| `PriceRecord` | One row each time a platform's price or stock for a ticket changes. Rows older than 30 days are deleted every 6 hours, except the newest row per platform and ticket, which is the baseline. |
| `SourceState` | When each platform may be checked next, so a restart doesn't check early and spend a rate limit. |
| `GuildSettings` | The update channel each server chose with `/setup`. |
| `Credential` | The stored Mannco.store login token. |
| `InventoryWatermark` | The highest item id seen in each watched inventory. Items above it are announced as new. |

On startup the bot loads the latest `PriceRecord` per platform and ticket as its baseline. A change that happened while the bot was down is announced on the first check.

## Internal API

The bot runs an HTTP API on port 3000 inside the container. `compose.yaml` does not publish the port.

| Endpoint | Returns |
|---|---|
| `GET /prices` | Both tickets with the price and stock on every platform. |
| `GET /prices/:item` | One ticket. `:item` is `craftable` or `non-craftable`. |
| `GET /sources` | Each platform's poll interval, last success, and last error. |
| `GET /health` | `{ "ok": true }`. Used by the Docker healthcheck. |

To read it from the host:

```sh
docker compose exec tour-of-duty-price bun -e "console.log(await (await fetch('http://localhost:3000/prices')).text())"
```

## Limitations

- STN, Merchant.tf, Quicksell.store and Chuni have no public API. The STN page layout and the other sites' internal APIs can change without notice. When that happens, `/sources` reports the error and `/mvm` marks the platform.
- The showcase.tf preview shows the item on its first class, without its paint or style. For an unusual, the link needs the effect's name to match showcase.tf's effect list, which the bot reads once a day. When the list can't be read or has no such effect, the message has no link. Team-coloured effects open in their RED version.
- Platform logos come from Google's favicon service, because several platforms block direct requests for their icons. Chuni uses the logo of CelestiAI, its maker.
- Chuni lists one "Tour of Duty Ticket" without saying whether it is craftable. Like the other platforms, it is matched by exact name, so it counts as the craftable ticket.
- คลังคุณ zell (tradable) reads <https://steamcommunity.com/id/zell_3/inventory/> through Steam's public inventory endpoint, which often answers `429` for minutes at a time. The stock shown is then the last recorded count. Tickets on a trade hold are not counted. The platform's logo is the account's profile picture, re-read once a day.
- A new item id does not always mean a new item. TF2 gives an item a new id when it is traded in and when a tool such as a Name Tag, Paint Can or Strange Part changes it, so those are announced too. An item only becomes visible after a successful inventory read, so during a long Steam `429` it is announced late.

## Development

```sh
bun install          # also generates the Prisma client
bun test
bun run typecheck
bun run db:migrate   # create a migration after changing prisma/schema.prisma
bun run dev
```
