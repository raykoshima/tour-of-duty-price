import { describe, expect, test } from "bun:test";
import { overallDirection, type Change } from "./changes.ts";
import { ITEMS } from "./items.ts";
import { comparePrice, formatPrice, formatPriceDelta, parseRefPrice, type Quote } from "./price.ts";
import { createMerchantSource } from "./sources/merchant.ts";
import { parseStnPage } from "./sources/stn.ts";

const ref = (metal: number, keys = 0) => ({ currency: "ref" as const, keys, metal });
const usd = (cents: number) => ({ currency: "usd" as const, cents });

describe("prices", () => {
  test("parses STN price text", () => {
    expect(parseRefPrice("39.77 ref")).toEqual(ref(39.77));
    expect(parseRefPrice("2 keys, 16 ref")).toEqual(ref(16, 2));
    expect(parseRefPrice("1 key")).toEqual(ref(0, 1));
  });

  test("keys outrank metal and float noise is ignored", () => {
    expect(comparePrice(ref(0, 1), ref(60))).toBeGreaterThan(0);
    expect(comparePrice(ref(37.66), ref(37.660000001))).toBe(0);
  });

  test("formats prices and deltas", () => {
    expect(formatPrice(usd(81))).toBe("$0.81");
    expect(formatPrice(ref(16, 2))).toBe("2 keys, 16 ref");
    expect(formatPriceDelta(ref(37.66), ref(37.77))).toBe("+0.11 ref");
    expect(formatPriceDelta(usd(83), usd(81))).toBe("-$0.02");
    expect(formatPrice({ currency: "thb", cents: 2800 })).toBe("฿28.00");
    expect(formatPriceDelta({ currency: "thb", cents: 2800 }, { currency: "thb", cents: 340 })).toBe("-฿24.60");
    expect(() => comparePrice(usd(80), { currency: "thb", cents: 80 })).toThrow();
  });
});

describe("change colour", () => {
  const change = (before: Quote, after: Quote): Change => ({
    source: createMerchantSource(10_000),
    item: ITEMS[0],
    before,
    after,
  });

  test("lower price is green even if stock fell", () => {
    expect(overallDirection(change({ price: usd(83), stock: 5 }, { price: usd(81), stock: 4 }))).toBe("better");
  });

  test("stock decides when price is unchanged", () => {
    expect(overallDirection(change({ price: usd(81), stock: 5 }, { price: usd(81), stock: 4 }))).toBe("worse");
    expect(overallDirection(change({ price: usd(81), stock: 4 }, { price: usd(81), stock: 5 }))).toBe("better");
  });

  test("delisting is red, relisting is green", () => {
    expect(overallDirection(change({ price: usd(81), stock: 1 }, { price: null, stock: 0 }))).toBe("worse");
    expect(overallDirection(change({ price: null, stock: 0 }, { price: usd(81), stock: 1 }))).toBe("better");
  });
});

test("reads price and stock from an STN item page", () => {
  // Fragment of https://stntrading.eu/item/tf2/Non-Craftable+Tour+of+Duty+Ticket
  const html =
    '<p class="mb-0" style="font-size: 18px;">Buy it for:</p><p class="mb-0" style="font-size: 18px;"><b>39.77 ref</b></p><p class="text-danger"><b>0</b> in Stock </p>';
  expect(parseStnPage(html)).toEqual({ price: ref(39.77), stock: 0 });
  expect(() => parseStnPage("<html></html>")).toThrow("layout");
});
