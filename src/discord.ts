import { overallDirection, priceDirection, stockDirection, type Change, type Direction } from "./changes.ts";
import { ITEM_IMAGE_URL, ITEMS } from "./items.ts";
import type { Monitor } from "./monitor.ts";
import { formatPrice, formatPriceDelta, type Price } from "./price.ts";

const COLORS: Record<Direction, number> = { better: 0x2ea043, worse: 0xda3633, same: 0x5865f2 };
const FOOTER = { text: "tour-of-duty-price" };
const MAX_EMBEDS_PER_MESSAGE = 10;

export interface Embed {
  title: string;
  url?: string;
  description?: string;
  color: number;
  fields?: { name: string; value: string; inline?: boolean }[];
  thumbnail?: { url: string };
  footer?: { text: string };
  timestamp?: string;
}

const showPrice = (price: Price | null) => (price ? formatPrice(price) : "Not listed");
const showStock = (stock: number | null) => (stock === null ? "—" : stock.toLocaleString("en-US"));

function priceField(before: Price | null, after: Price | null): string {
  const direction = priceDirection(before, after);
  if (direction === "same") return `${showPrice(after)}\nno change`;
  const marker = direction === "better" ? "🟢 ▼" : "🔴 ▲";
  const delta = before && after ? formatPriceDelta(before, after) : null;
  return `${marker} **${showPrice(after)}**\nwas ${showPrice(before)}${delta ? ` (${delta})` : ""}`;
}

function stockField(before: number | null, after: number | null): string {
  const direction = stockDirection(before, after);
  if (direction === "same") return `${showStock(after)}\nno change`;
  const marker = direction === "better" ? "🟢 ▲" : "🔴 ▼";
  const delta = after! - before!;
  return `${marker} **${showStock(after)}**\nwas ${showStock(before)} (${delta > 0 ? "+" : ""}${delta.toLocaleString("en-US")})`;
}

/** One change per embed, titled like GitHub's "[repo:branch]" pushes. */
export function changeEmbed(change: Change): Embed {
  const { source, item, before, after } = change;
  const fields = [{ name: "Price", value: priceField(before.price, after.price), inline: true }];
  if (source.tracksStock) fields.push({ name: "Stock", value: stockField(before.stock, after.stock), inline: true });
  return {
    title: `[${source.name}] ${item.name}`,
    url: source.itemUrl(item),
    color: COLORS[overallDirection(change)],
    fields,
    thumbnail: { url: ITEM_IMAGE_URL },
    footer: FOOTER,
    timestamp: new Date().toISOString(),
  };
}

/** Current price and stock of every item on every source, posted when the service starts. */
export function summaryEmbeds(monitor: Monitor): Embed[] {
  return ITEMS.map((item) => ({
    title: item.name,
    description: "Monitoring started. Current cheapest sell offers:",
    color: COLORS.same,
    fields: monitor.sources.map((source) => {
      const observation = monitor.observation(source.id, item.id);
      const error = monitor.status(source.id)?.lastError;
      let value: string;
      if (!observation) value = `⚠️ unavailable${error ? `\n${error.slice(0, 120)}` : ""}`;
      else {
        value = `[${showPrice(observation.quote.price)}](${source.itemUrl(item)})`;
        if (source.tracksStock) value += `\nstock ${showStock(observation.quote.stock)}`;
      }
      return { name: source.name, value, inline: true };
    }),
    thumbnail: { url: ITEM_IMAGE_URL },
    footer: FOOTER,
    timestamp: new Date().toISOString(),
  }));
}

async function post(url: string, embeds: Embed[]): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`${url}?wait=true`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "Tour of Duty Price", avatar_url: ITEM_IMAGE_URL, embeds }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return;
    if (res.status === 429) {
      const { retry_after } = (await res.json().catch(() => ({}))) as { retry_after?: number };
      await Bun.sleep(Math.ceil((retry_after ?? 1) * 1000));
      continue;
    }
    throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  }
  throw new Error("still rate limited after 3 attempts");
}

/** Sends to every webhook. A webhook URL is a secret, so errors name it by position only. */
export async function sendToWebhooks(urls: string[], embeds: Embed[]): Promise<void> {
  if (embeds.length === 0) return;
  const failures: string[] = [];
  await Promise.all(
    urls.map(async (url, index) => {
      try {
        for (let i = 0; i < embeds.length; i += MAX_EMBEDS_PER_MESSAGE) {
          await post(url, embeds.slice(i, i + MAX_EMBEDS_PER_MESSAGE));
        }
      } catch (error) {
        failures.push(`webhook #${index + 1}: ${error instanceof Error ? error.message : error}`);
      }
    }),
  );
  if (failures.length > 0) throw new Error(failures.join("; "));
}
