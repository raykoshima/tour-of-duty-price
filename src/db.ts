import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type PriceRecord } from "./generated/prisma/client.ts";
import type { ItemId } from "./items.ts";
import type { WatermarkStore } from "./new-items.ts";
import type { Price, Quote } from "./price.ts";

export type Db = PrismaClient;

export const createDb = (url: string): Db => new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

export interface StoredQuote {
  quote: Quote;
  observedAt: Date;
}

/** What the monitor keeps across restarts: price history, its baseline, and when each source is due. */
export interface MonitorStore {
  latest(): Promise<Map<string, Map<ItemId, StoredQuote>>>;
  save(sourceId: string, itemId: ItemId, quote: Quote, observedAt: Date): Promise<void>;
  nextPolls(): Promise<Map<string, Date>>;
  saveNextPoll(sourceId: string, at: Date): Promise<void>;
}

function toPrice(record: PriceRecord): Price | null {
  if ((record.currency === "usd" || record.currency === "thb") && record.cents !== null) {
    return { currency: record.currency, cents: record.cents };
  }
  if (record.currency === "ref") return { currency: "ref", keys: record.keys ?? 0, metal: record.metal ?? 0 };
  return null;
}

export function createMonitorStore(db: Db): MonitorStore {
  return {
    async latest() {
      const records = await db.priceRecord.findMany({
        distinct: ["source", "item"],
        orderBy: [{ source: "asc" }, { item: "asc" }, { observedAt: "desc" }],
      });
      const bySource = new Map<string, Map<ItemId, StoredQuote>>();
      for (const record of records) {
        const items = bySource.get(record.source) ?? new Map<ItemId, StoredQuote>();
        items.set(record.item as ItemId, {
          quote: { price: toPrice(record), stock: record.stock },
          observedAt: record.observedAt,
        });
        bySource.set(record.source, items);
      }
      return bySource;
    },
    async save(sourceId, itemId, { price, stock }, observedAt) {
      await db.priceRecord.create({
        data: {
          source: sourceId,
          item: itemId,
          currency: price?.currency ?? null,
          cents: price && price.currency !== "ref" ? price.cents : null,
          keys: price?.currency === "ref" ? price.keys : null,
          metal: price?.currency === "ref" ? price.metal : null,
          stock,
          observedAt,
        },
      });
    },
    async nextPolls() {
      const states = await db.sourceState.findMany();
      return new Map(states.map((state) => [state.source, state.nextPollAt]));
    },
    async saveNextPoll(source, nextPollAt) {
      await db.sourceState.upsert({ where: { source }, create: { source, nextPollAt }, update: { nextPollAt } });
    },
  };
}

export interface TokenStore {
  load(): Promise<string | null>;
  save(token: string): Promise<void>;
}

export function createTokenStore(db: Db, name: string): TokenStore {
  return {
    load: async () => (await db.credential.findUnique({ where: { name } }))?.value ?? null,
    save: async (value) => {
      await db.credential.upsert({ where: { name }, create: { name, value }, update: { value } });
    },
  };
}

export function createWatermarkStore(db: Db, source: string): WatermarkStore {
  return {
    load: async () => (await db.inventoryWatermark.findUnique({ where: { source } }))?.lastAssetId ?? null,
    save: async (lastAssetId) => {
      await db.inventoryWatermark.upsert({ where: { source }, create: { source, lastAssetId }, update: { lastAssetId } });
    },
  };
}

/**
 * Deletes price history older than `days`, except the newest record per (source, item):
 * that record is the baseline the monitor compares against after a restart.
 * Returns how many rows were deleted.
 */
export function pruneHistory(db: Db, days: number): Promise<number> {
  return db.$executeRaw`
    DELETE FROM "PriceRecord"
    WHERE "observedAt" < now() - make_interval(days => ${days}::int)
      AND id NOT IN (
        SELECT DISTINCT ON (source, item) id FROM "PriceRecord"
        ORDER BY source, item, "observedAt" DESC
      )`;
}
