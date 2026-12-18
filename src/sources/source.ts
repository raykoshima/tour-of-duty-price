import type { Item, ItemId } from "../items.ts";
import type { Quote } from "../price.ts";

export interface Source {
  id: string;
  name: string;
  /** Small square icon shown next to the platform name in Discord. */
  logoUrl: string;
  /** False for a personal inventory: it holds tickets but offers no price. */
  tracksPrice: boolean;
  /** False for backpack.tf: its classifieds have no single stock number. */
  tracksStock: boolean;
  intervalMs: number;
  itemUrl(item: Item): string;
  /** Returns a quote for every tracked item; an item with no sell offer has a null price. */
  fetchQuotes(): Promise<Map<ItemId, Quote>>;
}

// Several platforms block direct requests for their icons, so all logos come from one favicon service.
export const faviconUrl = (domain: string) => `https://www.google.com/s2/favicons?domain=${domain}&sz=128`;
