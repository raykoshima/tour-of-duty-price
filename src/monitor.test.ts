import { expect, test } from "bun:test";
import type { Change } from "./changes.ts";
import type { MonitorStore, StoredQuote } from "./db.ts";
import { ITEMS, type ItemId } from "./items.ts";
import { Monitor } from "./monitor.ts";
import type { Quote } from "./price.ts";
import type { Source } from "./sources/source.ts";

const usd = (cents: number, stock: number): Quote => ({ price: { currency: "usd", cents }, stock });

function fakeSource(quote: Quote, onFetch: () => void = () => {}): Source {
  return {
    id: "fake",
    name: "Fake",
    logoUrl: "",
    tracksPrice: true,
    tracksStock: true,
    intervalMs: 1_000_000,
    itemUrl: () => "",
    fetchQuotes: async () => {
      onFetch();
      return new Map(ITEMS.map((item) => [item.id, quote] as [ItemId, Quote]));
    },
  };
}

function memoryStore(initial: Quote | null, failSaves = false, nextPoll?: Date) {
  const saved: Quote[] = [];
  const nextPolls = new Map<string, Date>(nextPoll ? [["fake", nextPoll]] : []);
  const store: MonitorStore = {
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
    nextPolls: async () => new Map(nextPolls),
    async saveNextPoll(sourceId, at) {
      nextPolls.set(sourceId, at);
    },
  };
  return { store, saved, nextPolls };
}

async function firstPoll(source: Source, store: MonitorStore) {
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

test("a restart waits for the stored next check instead of polling at once", async () => {
  let fetches = 0;
  const { store } = memoryStore(usd(80, 5), false, new Date(Date.now() + 60_000));
  await firstPoll(fakeSource(usd(80, 5), () => fetches++), store);
  expect(fetches).toBe(0);
});

test("each check stores when the next one is due", async () => {
  const { store, nextPolls } = memoryStore(null);
  const before = Date.now();
  await firstPoll(fakeSource(usd(80, 5)), store);
  expect(nextPolls.get("fake")!.getTime()).toBeGreaterThanOrEqual(before + 1_000_000);
});

test("a stock drop at the same price is saved but not announced", async () => {
  const { store, saved } = memoryStore(usd(80, 5));
  const { monitor, notified } = await firstPoll(fakeSource(usd(80, 3)), store);
  expect(notified).toHaveLength(0);
  expect(saved).toHaveLength(ITEMS.length);
  expect(monitor.observation("fake", "craftable")?.quote).toEqual(usd(80, 3));
});

test("a stock rise at the same price is announced", async () => {
  const { store } = memoryStore(usd(80, 3));
  const { notified } = await firstPoll(fakeSource(usd(80, 5)), store);
  expect(notified).toHaveLength(ITEMS.length);
});

test("a price change is announced even when stock fell", async () => {
  const { store } = memoryStore(usd(80, 5));
  const { notified } = await firstPoll(fakeSource(usd(85, 3)), store);
  expect(notified).toHaveLength(ITEMS.length);
});

const unlisted = (stock: number): Quote => ({ price: null, stock });

test("an item going unlisted is saved but not announced", async () => {
  const { store, saved } = memoryStore(usd(80, 0));
  const { monitor, notified } = await firstPoll(fakeSource(unlisted(0)), store);
  expect(notified).toHaveLength(0);
  expect(saved).toHaveLength(ITEMS.length);
  expect(monitor.observation("fake", "craftable")?.quote).toEqual(unlisted(0));
});

test("an item being relisted is saved but not announced", async () => {
  const { store, saved } = memoryStore(unlisted(0));
  const { notified } = await firstPoll(fakeSource(usd(80, 1)), store);
  expect(notified).toHaveLength(0);
  expect(saved).toHaveLength(ITEMS.length);
});
