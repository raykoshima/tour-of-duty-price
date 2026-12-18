import type { APIEmbed } from "discord.js";
import { overallDirection, priceDirection, stockDirection, type Change, type Direction } from "./changes.ts";
import { ITEM_IMAGE_URL, ITEMS } from "./items.ts";
import type { Monitor } from "./monitor.ts";
import { formatPrice, formatPriceDelta, type Price } from "./price.ts";

const COLORS: Record<Direction, number> = { better: 0x2ea043, worse: 0xda3633, same: 0x5865f2 };
const FOOTER = { text: "tour-of-duty-price" };

const showPrice = (price: Price | null) => (price ? formatPrice(price) : "Not listed");
const showStock = (stock: number | null) => (stock === null ? "—" : stock.toLocaleString("en-US"));
/** Discord timestamp, shown in each reader's timezone as "20/04/2021, 16:20". */
const at = (ms: number) => `<t:${Math.floor(ms / 1000)}:s>`;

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

/** One embed per change: the platform and its logo on top, then the ticket with Price and Stock fields. */
export function changeEmbed(change: Change): APIEmbed {
  const { source, item, before, after } = change;
  const url = source.itemUrl(item);
  const fields = [{ name: "Price", value: priceField(before.price, after.price), inline: true }];
  if (source.tracksStock) fields.push({ name: "Stock", value: stockField(before.stock, after.stock), inline: true });
  return {
    author: { name: source.name, icon_url: source.logoUrl, url },
    title: item.name,
    url,
    description: `Updated ${at(Date.now())}`,
    color: COLORS[overallDirection(change)],
    fields,
    thumbnail: { url: ITEM_IMAGE_URL },
    footer: FOOTER,
    timestamp: new Date().toISOString(),
  };
}

/** /mvm: one embed per platform with the latest recorded price and stock of both tickets. */
export function latestPriceEmbeds(monitor: Monitor): APIEmbed[] {
  return monitor.sources.map((source) => {
    const error = monitor.status(source.id)?.lastError;
    return {
      author: { name: source.name, icon_url: source.logoUrl },
      color: COLORS.same,
      description: error ? "⚠️ The last check failed. These are the last recorded values." : undefined,
      fields: ITEMS.map((item) => {
        const observation = monitor.observation(source.id, item.id);
        if (!observation) return { name: item.name, value: "No data yet", inline: true };
        const lines = [`[**${showPrice(observation.quote.price)}**](${source.itemUrl(item)})`];
        if (source.tracksStock) {
          const { stock } = observation.quote;
          lines.push(`Stock: ${showStock(stock)}${stock === null ? "" : stock > 0 ? " :green_circle:" : " :red_circle:"}`);
        }
        lines.push(`Changed ${at(observation.since)}`);
        if (observation.checkedAt) lines.push(`Checked ${at(observation.checkedAt)}`);
        return { name: item.name, value: lines.join("\n"), inline: true };
      }),
    };
  });
}
