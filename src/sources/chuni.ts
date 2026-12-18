import { getJson } from "../http.ts";
import { ITEMS, type ItemId } from "../items.ts";
import type { Quote } from "../price.ts";
import { faviconUrl, type Source } from "./source.ts";

// The shop's own catalogue endpoint. One request lists every item with its THB price and stock.
interface ShopItem {
  name: string;
  /** Price in baht, such as 28 or 3.4. */
  thb: number;
  count: number;
}

export function createChuniSource(intervalMs: number): Source {
  return {
    id: "chuni",
    name: "Chuni (tf2.chuni.ai)",
    // Chuni is made by CelestiAI, whose logo is the shop's brand mark.
    logoUrl: faviconUrl("celestiai.co"),
    tracksPrice: true,
    tracksStock: true,
    intervalMs,
    itemUrl: () => "https://tf2.chuni.ai/",
    async fetchQuotes() {
      const data = await getJson<{ items?: ShopItem[] }>("chuni items", "https://tf2.chuni.ai/api/items");
      if (!Array.isArray(data.items)) throw new Error("chuni items: response has no items array");
      const quotes = new Map<ItemId, Quote>();
      for (const item of ITEMS) {
        // The shop lists a ticket under its exact name; an item it doesn't carry is absent.
        const listed = data.items.find((entry) => entry.name === item.name);
        quotes.set(
          item.id,
          listed
            ? { price: { currency: "thb", cents: Math.round(listed.thb * 100) }, stock: listed.count }
            : { price: null, stock: 0 },
        );
      }
      return quotes;
    },
  };
}
