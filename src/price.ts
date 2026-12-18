export type Price =
  | { currency: "usd"; cents: number }
  | { currency: "ref"; keys: number; metal: number };

/** Cheapest sell offer and units in stock. `stock` is null for sources that don't track stock. */
export interface Quote {
  price: Price | null;
  stock: number | null;
}

const toScrapHundredths = (metal: number) => Math.round(metal * 100);

/** Negative when `a` is cheaper than `b`. Both must share a currency. */
export function comparePrice(a: Price, b: Price): number {
  if (a.currency === "usd" && b.currency === "usd") return a.cents - b.cents;
  if (a.currency === "ref" && b.currency === "ref") {
    return a.keys - b.keys || toScrapHundredths(a.metal) - toScrapHundredths(b.metal);
  }
  throw new Error(`Cannot compare ${a.currency} with ${b.currency}`);
}

const formatMetal = (metal: number) => `${Number(metal.toFixed(2))} ref`;

export function formatPrice(price: Price): string {
  if (price.currency === "usd") return `$${(price.cents / 100).toFixed(2)}`;
  if (price.keys === 0) return formatMetal(price.metal);
  const keys = `${price.keys} key${price.keys === 1 ? "" : "s"}`;
  return price.metal === 0 ? keys : `${keys}, ${formatMetal(price.metal)}`;
}

/** Signed difference such as "+0.11 ref" or "-$0.02", or null when it can't be expressed in one unit. */
export function formatPriceDelta(before: Price, after: Price): string | null {
  if (before.currency === "usd" && after.currency === "usd") {
    const diff = after.cents - before.cents;
    return `${diff < 0 ? "-" : "+"}$${(Math.abs(diff) / 100).toFixed(2)}`;
  }
  if (before.currency === "ref" && after.currency === "ref" && before.keys === after.keys) {
    const diff = (toScrapHundredths(after.metal) - toScrapHundredths(before.metal)) / 100;
    return `${diff < 0 ? "-" : "+"}${formatMetal(Math.abs(diff))}`;
  }
  return null;
}

/** Parses STN-style text: "39.77 ref", "1 key", "2 keys, 16 ref". */
export function parseRefPrice(text: string): Price {
  const keys = text.match(/([\d.]+)\s*keys?/i);
  const metal = text.match(/([\d.]+)\s*ref/i);
  if (!keys && !metal) throw new Error(`Unrecognised ref price: "${text}"`);
  return {
    currency: "ref",
    keys: keys ? Number(keys[1]) : 0,
    metal: metal ? Number(metal[1]) : 0,
  };
}
