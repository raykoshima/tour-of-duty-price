import { request } from "../http.ts";
import { ITEMS, type ItemId } from "../items.ts";
import { parseRefPrice, type Quote } from "../price.ts";
import { faviconUrl, type Source } from "./source.ts";

// STN has no keyless API. Its item page states the price it sells at ("Buy it for") and its stock.
const BUY_BLOCK = /Buy it for:<\/p>\s*<p[^>]*>\s*<b>([^<]+)<\/b>\s*<\/p>\s*<p[^>]*>\s*<b[^>]*>([\d,]+)<\/b>\s*in Stock/i;

const pageUrl = (name: string) => `https://stntrading.eu/item/tf2/${encodeURIComponent(name).replace(/%20/g, "+")}`;

export function parseStnPage(html: string): Quote {
  const match = html.match(BUY_BLOCK);
  if (!match?.[1] || !match[2]) throw new Error("STN: price block not found, page layout may have changed");
  return { price: parseRefPrice(match[1]), stock: Number(match[2].replace(/,/g, "")) };
}

export function createStnSource(intervalMs: number): Source {
  return {
    id: "stn",
    name: "STN Trading",
    logoUrl: faviconUrl("stntrading.eu"),
    tracksPrice: true,
    tracksStock: true,
    intervalMs,
    itemUrl: (item) => pageUrl(item.name),
    async fetchQuotes() {
      const quotes = new Map<ItemId, Quote>();
      for (const item of ITEMS) {
        const res = await request("stn item page", pageUrl(item.name));
        quotes.set(item.id, parseStnPage(await res.text()));
      }
      return quotes;
    },
  };
}
