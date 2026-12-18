import type { Item, ItemId } from "../items.ts";
import type { Quote } from "../price.ts";

export interface Source {
  id: string;
  name: string;
  /** False for backpack.tf: its classifieds have no single stock number. */
  tracksStock: boolean;
  intervalMs: number;
  itemUrl(item: Item): string;
  /** Returns a quote for every tracked item; an item with no sell offer has a null price. */
  fetchQuotes(): Promise<Map<ItemId, Quote>>;
}
