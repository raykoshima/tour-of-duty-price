import { getJson } from "../http.ts";
import { ITEMS, type ItemId } from "../items.ts";
import type { Quote } from "../price.ts";
import { faviconUrl, type Source } from "./source.ts";

// Undocumented API used by merchant.tf's own frontend. Every parameter must be present, even empty.
const QUERY = new URLSearchParams({
  page: "0",
  search: "Tour of Duty Ticket",
  sort: "asc",
  quality: "",
  effect: "",
  classes: "",
  type: "",
});

const SLUGS: Record<ItemId, string> = {
  craftable: "tour-of-duty-ticket",
  "non-craftable": "non-craftable-tour-of-duty-ticket",
};

interface SiteItem {
  sku: string;
  /** USD cents. */
  price: number;
  stackSize: number;
}

export function createMerchantSource(intervalMs: number): Source {
  return {
    id: "merchant",
    name: "Merchant.tf",
    logoUrl: faviconUrl("merchant.tf"),
    tracksPrice: true,
    tracksStock: true,
    intervalMs,
    itemUrl: (item) => `https://merchant.tf/trade/${SLUGS[item.id]}`,
    async fetchQuotes() {
      const data = await getJson<{ items?: SiteItem[] }>(
        "merchant.tf inventory",
        `https://api.merchant.tf/inventory/site?${QUERY}`,
      );
      if (!Array.isArray(data.items)) throw new Error("merchant.tf inventory: response has no items array");
      const quotes = new Map<ItemId, Quote>();
      for (const item of ITEMS) {
        // An item the site doesn't hold is absent from the response.
        const listed = data.items.find((entry) => entry.sku === item.sku);
        quotes.set(
          item.id,
          listed ? { price: { currency: "usd", cents: listed.price }, stock: listed.stackSize } : { price: null, stock: 0 },
        );
      }
      return quotes;
    },
  };
}
