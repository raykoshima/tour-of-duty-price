import { getJson } from "../http.ts";
import { ITEMS, type ItemId } from "../items.ts";
import type { Quote } from "../price.ts";
import { faviconUrl, type Source } from "./source.ts";

interface Listing {
  intent: "buy" | "sell";
  /** Value in refined metal, used for sorting. */
  price: number;
  currencies: { keys?: number; metal?: number };
}

export function createBptfSource(accessToken: string, intervalMs: number): Source {
  return {
    id: "bptf",
    name: "backpack.tf",
    logoUrl: faviconUrl("backpack.tf"),
    tracksPrice: true,
    tracksStock: false,
    intervalMs,
    itemUrl: (item) =>
      `https://backpack.tf/stats/Unique/Tour%20of%20Duty%20Ticket/Tradable/${item.craftable ? "Craftable" : "Non-Craftable"}`,
    async fetchQuotes() {
      const quotes = new Map<ItemId, Quote>();
      for (const item of ITEMS) {
        const query = new URLSearchParams({ sku: item.name, appid: "440", token: accessToken });
        const data = await getJson<{ listings?: Listing[] }>(
          "backpack.tf snapshot",
          `https://backpack.tf/api/classifieds/listings/snapshot?${query}`,
        );
        if (!Array.isArray(data.listings)) throw new Error("backpack.tf snapshot: response has no listings array");
        const cheapest = data.listings
          .filter((listing) => listing.intent === "sell")
          .sort((a, b) => a.price - b.price)[0];
        quotes.set(item.id, {
          price: cheapest
            ? { currency: "ref", keys: cheapest.currencies.keys ?? 0, metal: cheapest.currencies.metal ?? 0 }
            : null,
          stock: null,
        });
      }
      return quotes;
    },
  };
}
