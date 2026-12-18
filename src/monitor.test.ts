import { expect, test } from "bun:test";
import type { Change } from "./changes.ts";
import type { QuoteStore, StoredQuote } from "./db.ts";
import { ITEMS, type ItemId } from "./items.ts";
import { Monitor } from "./monitor.ts";
import type { Quote } from "./price.ts";
import type { Source } from "./sources/source.ts";

const usd = (cents: number, stock: number): Quote => ({ price: { currency: "usd", cents }, stock });

function fakeSource(quote: Quote): Source {
  return {
    id: "fake",
    name: "Fake",
    logoUrl: "",
    tracksStock: true,
    intervalMs: 1_000_000,
    itemUrl: () => "",
    fetchQuotes: async () => new Map(ITEMS.map((item) => [item.id, quote] as [ItemId, Quote])),
  };
}

function memoryStore(initial: Quote | null, failSaves = false) {
  const saved: Quote[] = [];
  const store: QuoteStore = {
    async latest() {
      if (!initial) return new Map();
      const items = new Map<ItemId, StoredQuote>(
        ITEMS.map((item) => [item.id, { quote: initial, observedAt: new Date(0) }]),
      );
      return new Map([["fake", items]]);
    },
    async save(_source, _item, quote) {
      if (failSaves) throw new Error("db down");
      saved.push(quote);
    },
  };
  return { store, saved };
}

async function firstPoll(source: Source, store: QuoteStore) {
  const notified: Change[] = [];
  const monitor = new Monitor([source], store, async (changes) => void notified.push(...changes));
  await monitor.start();
  await Bun.sleep(20);
  return { monitor, notified };
}

test("first run records a baseline without notifying", async () => {
  const { store, saved } = memoryStore(null);
  const { notified } = await firstPoll(fakeSource(usd(80, 5)), store);
  expect(notified).toHaveLength(0);
  expect(saved).toHaveLength(ITEMS.length);
});

test("after a restart, a change against the stored baseline is announced and saved", async () => {
  const { store, saved } = memoryStore(usd(83, 5));
  const { notified } = await firstPoll(fakeSource(usd(80, 5)), store);
  expect(notified.map((change) => change.after)).toEqual(ITEMS.map(() => usd(80, 5)));
  expect(notified[0]?.before).toEqual(usd(83, 5));
  expect(saved).toHaveLength(ITEMS.length);
});

test("an unchanged quote is neither saved nor announced", async () => {
  const { store, saved } = memoryStore(usd(80, 5));
  const { notified } = await firstPoll(fakeSource(usd(80, 5)), store);
  expect(notified).toHaveLength(0);
  expect(saved).toHaveLength(0);
});

test("a failed save keeps the old baseline so the change is not lost", async () => {
  const { store } = memoryStore(usd(83, 5), true);
  const { monitor, notified } = await firstPoll(fakeSource(usd(80, 5)), store);
  expect(notified).toHaveLength(0);
  expect(monitor.observation("fake", "craftable")?.quote).toEqual(usd(83, 5));
});
