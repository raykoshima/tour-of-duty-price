import { getJson } from "../http.ts";
import { ITEMS, type ItemId } from "../items.ts";
import type { Quote } from "../price.ts";
import { faviconUrl, type Source } from "./source.ts";

// Undocumented API behind quicksell.store/trade. The "ours" side lists what the site sells,
// one entry per item, 80 per page; `loaded.ours` is the offset.
const PAGE_SIZE = 80;
const MAX_PAGES = 10;

const filter = (name: string, maxKeys: number) => ({
  classies: false,
  filter: {
    name,
    class: [],
    quality: [],
    type: [],
    effect: [],
    price: { from: { keys: 0, ref: 0 }, to: { keys: maxKeys, ref: maxKeys ? 80 : 0 }, sort: "none" },
  },
});

interface StockEntry {
  name: string;
  /** [keys, ref] */
  price: [number, number];
  /** Total price in scrap, for ordering. */
  scrap: number;
}

async function loadStock(search: string): Promise<StockEntry[]> {
  const entries: StockEntry[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await getJson<{ inv?: StockEntry[] }>("quicksell inventory", "https://quicksell.store/api/load_inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        side: "ours",
        filters: { ours: filter(search, 10000), theirs: filter("", 0) },
        loaded: { ours: entries.length, theirs: 0 },
      }),
    });
    if (!Array.isArray(data.inv)) throw new Error("quicksell inventory: response has no inv array");
    entries.push(...data.inv);
    if (data.inv.length < PAGE_SIZE) return entries;
  }
  throw new Error(`quicksell inventory: more than ${MAX_PAGES * PAGE_SIZE} entries, stock would be undercounted`);
}

export function createQuicksellSource(intervalMs: number): Source {
  return {
    id: "quicksell",
    name: "Quicksell.store",
    logoUrl: faviconUrl("quicksell.store"),
    tracksPrice: true,
    tracksStock: true,
    intervalMs,
    itemUrl: () => "https://quicksell.store/trade",
    async fetchQuotes() {
      const stock = await loadStock("Tour of Duty Ticket");
      const quotes = new Map<ItemId, Quote>();
      for (const item of ITEMS) {
        // The search matches substrings, so keep only exact names.
        const units = stock.filter((entry) => entry.name === item.name);
        const cheapest = units.reduce<StockEntry | undefined>((min, e) => (!min || e.scrap < min.scrap ? e : min), undefined);
        quotes.set(item.id, {
          price: cheapest ? { currency: "ref", keys: cheapest.price[0], metal: cheapest.price[1] } : null,
          stock: units.length,
        });
      }
      return quotes;
    },
  };
}
