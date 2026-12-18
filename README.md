# tour-of-duty-price

Watches the cheapest sell offer for the TF2 **Tour of Duty Ticket** and **Non-Craftable Tour of Duty Ticket** on five marketplaces, and posts to Discord webhooks when a price or stock count changes.

| Platform | Price | Stock | Data source | Credential |
|---|---|---|---|---|
| backpack.tf | ref | no | Classifieds snapshot API | Third Party Access Token |
| Mannco.store | USD | yes | Official API | API key |
| STN Trading | ref | yes | Item page | none |
| Merchant.tf | USD | yes | The site's inventory API | none |
| Quicksell.store | ref | yes | The site's trade inventory API | none |

Each change posts one embed with **Price** and **Stock** fields. The embed is green when the ticket got cheaper, or when stock rose at the same price. It is red when the ticket got more expensive or stock fell. When the service starts, it posts the current prices of every platform.

## Run with Docker

1. Copy the example config and fill it in:

   ```sh
   cp .env.example .env
   ```

2. Start the service:

   ```sh
   docker compose up -d --build
   ```

3. Check the logs:

   ```sh
   docker compose logs -f
   ```

After you edit `.env`, apply it with `docker compose up -d`. After you change the code, run `docker compose up -d --build`.

To test your webhooks with two sample embeds, run:

```sh
docker compose exec tour-of-duty-price bun run src/preview.ts
```

## Configuration

All settings live in `.env`. See [`.env.example`](.env.example) for every option.

| Variable | Default | Description |
|---|---|---|
| `DISCORD_WEBHOOK_URLS` | empty | Webhook URLs, separated by commas or new lines. |
| `NOTIFY_ON_START` | `true` | Post current prices when the service starts. |
| `<PLATFORM>_ENABLED` | `true` | Turn a platform on or off. `<PLATFORM>` is `BPTF`, `MANNCO`, `STN`, `MERCHANT` or `QUICKSELL`. |
| `<PLATFORM>_POLL_INTERVAL_SECONDS` | 30, 10, 400, 10, 10 | Seconds between checks. |
| `BPTF_ACCESS_TOKEN` | empty | Required while backpack.tf is enabled. Get it from <https://backpack.tf/connections>. |
| `MANNCO_API_KEY` | empty | Required while Mannco.store is enabled. Get it from your Mannco.store account settings. |

The minimum poll intervals follow each site's rate limit:

| Platform | Minimum | Reason |
|---|---|---|
| backpack.tf | 10 s | Allows only short bursts. A check makes 2 requests. |
| Mannco.store | 5 s | 60 listing requests per minute. A check makes 4 requests. |
| STN Trading | 360 s | 20 requests per hour per IP. A check makes 2 requests. |
| Merchant.tf | 5 s | A check makes 1 request. |
| Quicksell.store | 5 s | A check makes 1 request per 80 units in stock. |

When a site answers `429 Too Many Requests`, the service waits as long as the site asks before it tries again.

## Internal API

The service runs an HTTP API on port 3000 inside the container. `compose.yaml` does not publish the port.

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

- The service keeps state in memory. After a restart, the first check of each platform becomes the new baseline, so a change that happened while the service was down is not announced.
- STN, Merchant.tf and Quicksell.store have no public API. The STN page layout and the Merchant.tf and Quicksell.store inventory APIs can change without notice. When that happens, `/sources` reports the error.

## Development

```sh
bun install
bun test
bun run typecheck
bun run dev
```
