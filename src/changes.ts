import type { Item } from "./items.ts";
import { comparePrice, type Price, type Quote } from "./price.ts";
import type { Source } from "./sources/source.ts";

/** "better" means better for a buyer: cheaper, newly listed, or more stock. */
export type Direction = "better" | "worse" | "same";

export interface Change {
  source: Source;
  item: Item;
  before: Quote;
  after: Quote;
}

export function priceDirection(before: Price | null, after: Price | null): Direction {
  if (before === null && after === null) return "same";
  if (before === null) return "better";
  if (after === null) return "worse";
  const diff = comparePrice(after, before);
  return diff < 0 ? "better" : diff > 0 ? "worse" : "same";
}

export function stockDirection(before: number | null, after: number | null): Direction {
  if (before === null || after === null || before === after) return "same";
  return after > before ? "better" : "worse";
}

/** Price decides the colour; stock decides only when the price held still. */
export function overallDirection(change: Change): Direction {
  const price = priceDirection(change.before.price, change.after.price);
  return price !== "same" ? price : stockDirection(change.before.stock, change.after.stock);
}

export function isChanged(before: Quote, after: Quote): boolean {
  return (
    priceDirection(before.price, after.price) !== "same" || stockDirection(before.stock, after.stock) !== "same"
  );
}

/**
 * A price change between two listed prices is announced; an item going unlisted or being relisted is not.
 * Otherwise a stock change is announced only when stock rose.
 */
export function isAnnounced(change: Change): boolean {
  const { price: before } = change.before;
  const { price: after } = change.after;
  if ((before === null) !== (after === null)) return false;
  if (priceDirection(before, after) !== "same") return true;
  return stockDirection(change.before.stock, change.after.stock) === "better";
}
