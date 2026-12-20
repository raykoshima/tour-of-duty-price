import { getJson, RateLimitedError, request } from "../http.ts";
import { ITEMS, type ItemId } from "../items.ts";
import { log } from "../log.ts";
import type { Quote } from "../price.ts";
import { faviconUrl, type Source } from "./source.ts";

const TF2_APP_ID = 440;
/** The largest page the community inventory endpoint serves. */
const PAGE_SIZE = 2000;
const MAX_PAGES = 30;
const AVATAR_REFRESH_MS = 24 * 60 * 60 * 1000;
/** Both tickets share this name on Steam; only the crafting note tells them apart. */
const TICKET_NAME = "Tour of Duty Ticket";
const NOT_CRAFTABLE = /not (?:usable|useable) in crafting|non[- ]craftable|cannot be used in crafting/i;
const HEADERS = { Accept: "application/json, text/xml;q=0.8", "Accept-Language": "en-US,en;q=0.9" };

export interface Asset {
  assetid: string;
  classid: string;
  instanceid?: string;
  amount?: string;
}

export interface Description {
  classid: string;
  instanceid?: string;
  market_hash_name?: string;
  name?: string;
  /** Quality colour as hex without "#", such as "8650AC" for Unusual. */
  name_color?: string;
  /** Such as "Strange Hat - Points Scored: 0" or "Level 1 Strange Part". */
  type?: string;
  icon_url?: string;
  icon_url_large?: string;
  /** 1 when the item can be traded right now; 0 while untradable or on a trade hold. */
  tradable?: number;
  descriptions?: { value: string }[];
  /** Includes the wiki link, whose `id` is the item's definition index. */
  actions?: { link?: string; name?: string }[];
  tags?: { category: string; localized_tag_name: string }[];
}

export interface InventoryPage {
  success?: boolean | number;
  assets?: Asset[];
  descriptions?: Description[];
  more_items?: number;
  last_assetid?: string;
}

const descriptionKey = (entry: { classid: string; instanceid?: string }) => `${entry.classid}:${entry.instanceid || "0"}`;

/** Every item in a whole inventory with its description, once per asset id. */
export function inventoryItems(pages: InventoryPage[]): { asset: Asset; description: Description }[] {
  const descriptions = new Map<string, Description>();
  const assets = new Map<string, Asset>();
  for (const page of pages) {
    for (const description of page.descriptions ?? []) descriptions.set(descriptionKey(description), description);
    for (const asset of page.assets ?? []) assets.set(asset.assetid, asset);
  }
  return [...assets.values()].map((asset) => {
    const description = descriptions.get(descriptionKey(asset));
    if (!description) throw new Error("steam inventory: an item has no description");
    return { asset, description };
  });
}

/** Counts the tradable tickets in a whole inventory, split into craftable and non-craftable. */
export function countTradableTickets(pages: InventoryPage[]): Map<ItemId, number> {
  const counts = new Map<ItemId, number>(ITEMS.map((item) => [item.id, 0]));
  for (const { asset, description } of inventoryItems(pages)) {
    if ((description.market_hash_name || description.name) !== TICKET_NAME || description.tradable !== 1) continue;
    const notes = (description.descriptions ?? []).map((line) => line.value).join("\n");
    const id: ItemId = NOT_CRAFTABLE.test(notes) ? "non-craftable" : "craftable";
    counts.set(id, counts.get(id)! + (Number(asset.amount) || 1));
  }
  return counts;
}

/** The full-size avatar from a profile's `?xml=1` page, or null when it has none. */
export function parseAvatarUrl(xml: string): string | null {
  const url = xml.match(/<avatarFull>\s*(?:<!\[CDATA\[)?\s*(https:\/\/[^\s<\]]+)/)?.[1];
  return url && /^https:\/\/[\w.-]+\.(?:steamstatic\.com|akamaihd\.net)\//.test(url) ? url : null;
}

/** The profile's display name from its `?xml=1` page, or null when it has none. */
export function parseSteamName(xml: string): string | null {
  const name = xml.match(/<steamID>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]*))\s*<\/steamID>/);
  const value = (name?.[1] ?? name?.[2] ?? "").trim();
  return value ? value.slice(0, 64) : null;
}

/** Reads a whole public TF2 inventory, page by page. */
export async function fetchInventory(id: string, steamId: string): Promise<InventoryPage[]> {
  const pages: InventoryPage[] = [];
  let cursor = "";
  for (;;) {
    const query = new URLSearchParams({ l: "english", count: String(PAGE_SIZE) });
    if (cursor) query.set("start_assetid", cursor);
    const page = await getJson<InventoryPage | null>(
      `${id} inventory`,
      `https://steamcommunity.com/inventory/${steamId}/${TF2_APP_ID}/2?${query}`,
      { headers: HEADERS },
    );
    if (!page || (page.success !== 1 && page.success !== true)) {
      throw new Error(`${id} inventory: Steam could not load it; it may be private`);
    }
    pages.push(page);
    if (!page.more_items) return pages;
    if (!page.last_assetid || page.last_assetid === cursor || pages.length >= MAX_PAGES) {
      throw new Error(`${id} inventory: pagination stopped before the end`);
    }
    cursor = page.last_assetid;
  }
}

export interface SteamProfile {
  readonly avatarUrl: string | null;
  readonly name: string | null;
  /** Re-reads the picture and name at most once a day. Never throws. */
  refresh(): Promise<void>;
}

export function createSteamProfile(id: string, steamId: string): SteamProfile {
  let avatarUrl: string | null = null;
  let name: string | null = null;
  let checkedAt = 0;
  return {
    get avatarUrl() {
      return avatarUrl;
    },
    get name() {
      return name;
    },
    async refresh() {
      if (Date.now() - checkedAt < AVATAR_REFRESH_MS) return;
      checkedAt = Date.now();
      try {
        const response = await request(`${id} profile`, `https://steamcommunity.com/profiles/${steamId}/?xml=1`, {
          headers: HEADERS,
        });
        const xml = await response.text();
        avatarUrl = parseAvatarUrl(xml) ?? avatarUrl;
        name = parseSteamName(xml) ?? name;
      } catch (error) {
        // The picture and name are decoration: keep the old ones and carry on.
        log(`[${id}] profile not updated: ${error instanceof Error ? error.message : error}`);
      }
    },
  };
}

/**
 * Reads an inventory on its own timer and hands each full read to `onInventory`, for an
 * account that has no ticket source to reuse. Waits out a 429 as long as Steam asks.
 */
export function pollInventory(options: {
  id: string;
  steamId: string;
  intervalMs: number;
  profile: SteamProfile;
  onInventory: (pages: InventoryPage[]) => Promise<void>;
}): void {
  const { id, steamId, intervalMs, profile, onInventory } = options;
  let lastError: string | null = null;
  void (async () => {
    for (;;) {
      let wait = intervalMs;
      try {
        await profile.refresh();
        await onInventory(await fetchInventory(id, steamId));
        if (lastError) log(`[${id}] recovered`);
        lastError = null;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message !== lastError) log(`[${id}] ${message}`);
        lastError = message;
        if (error instanceof RateLimitedError) wait = Math.max(intervalMs, error.retryAfterMs);
      }
      await Bun.sleep(wait);
    }
  })();
}

/**
 * A person's public Steam inventory as a stock-only platform: how many tradable tickets they hold.
 * The platform's logo is the account's profile picture. `onInventory` gets every full read, so
 * other checks reuse it without another request to Steam; its errors are logged and never fail
 * the ticket count.
 */
export function createSteamInventorySource(options: {
  id: string;
  name: string;
  steamId: string;
  intervalMs: number;
  profile: SteamProfile;
  onInventory?: (pages: InventoryPage[]) => Promise<void>;
}): Source {
  const { id, name, steamId, intervalMs, profile, onInventory } = options;
  return {
    id,
    name,
    get logoUrl() {
      return profile.avatarUrl ?? faviconUrl("steamcommunity.com");
    },
    tracksPrice: false,
    tracksStock: true,
    intervalMs,
    itemUrl: () => `https://steamcommunity.com/profiles/${steamId}/inventory/#${TF2_APP_ID}`,
    async fetchQuotes() {
      await profile.refresh();
      const pages = await fetchInventory(id, steamId);
      await onInventory?.(pages).catch((error) => log(`[${id}] inventory check failed: ${error}`));
      const quotes = new Map<ItemId, Quote>();
      for (const [itemId, stock] of countTradableTickets(pages)) quotes.set(itemId, { price: null, stock });
      return quotes;
    },
  };
}
