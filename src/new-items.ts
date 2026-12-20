import type { APIEmbed } from "discord.js";
import { log } from "./log.ts";
import { inventoryItems, type Asset, type Description, type InventoryPage } from "./sources/steam-inventory.ts";

export type NewItemKind = "unusual" | "strange-part" | "cosmetic" | "strange-weapon";

const KIND_LABEL: Record<NewItemKind, string> = {
  unusual: "New Unusual",
  "strange-part": "New Strange Part",
  cosmetic: "New Cosmetic",
  "strange-weapon": "New Strange Weapon",
};

/** Unusual by default, so it says nothing about what was unboxed. */
const IGNORED_UNUSUALS = new Set(["Unusual Horseless Headless Horsemann's Headtaker"]);
/** "Unusual Taunt: <taunt> Unusualifier", a tool that makes a taunt Unusual. */
export const UNUSUALIFIER = /Unusualifier$/;
const EFFECT_LINE = /^★ Unusual Effect: (.+)$/;
const TRADABLE_AFTER = /Tradable After: \w+, (.+?) \((\d+:\d+:\d+)\) GMT/;
const WEAPON_TYPE = /weapon$|PDA$|^Building$/;
const STRANGE_PART = /^Strange (?:Cosmetic )?Part:/;
const WIKI_DEFINDEX = /itemredirect\.php\?id=(\d+)/;
const ITEM_IMAGE = (icon: string) => `https://community.steamstatic.com/economy/image/${icon}/360fx360f`;

export interface NewItem {
  kind: NewItemKind;
  assetId: string;
  name: string;
  quality: string | null;
  /** The unusual effect, such as "Burning Flames"; null when the item has none. */
  effect: string | null;
  /** True when it can be traded now; otherwise when its trade hold ends. */
  tradable: true | Date;
  imageUrl: string | null;
  color: number | null;
  /** TF2 item definition index, read from the item's wiki link. */
  defindex: string | null;
  /** The first class that can use it, such as "Spy". */
  playerClass: string | null;
  /** Steam's Type tag, such as "Cosmetic" or "Taunt 1". */
  slot: string | null;
}

const tag = (description: Description, category: string) =>
  description.tags?.find((entry) => entry.category === category)?.localized_tag_name ?? null;
const lines = (description: Description) => (description.descriptions ?? []).map((line) => line.value);

/** Which announced group an item belongs to, or null when it is not announced. */
export function classify(description: Description): NewItemKind | null {
  const name = description.market_hash_name || description.name || "";
  const quality = tag(description, "Quality");
  const type = tag(description, "Type") ?? "";
  if (quality === "Unusual" || UNUSUALIFIER.test(name)) return IGNORED_UNUSUALS.has(name) ? null : "unusual";
  if (STRANGE_PART.test(name)) return "strange-part";
  if (type === "Cosmetic") return "cosmetic";
  // Strange Genuine and Strange Vintage weapons keep their first quality as the tag.
  const strange = quality === "Strange" || (description.type ?? "").startsWith("Strange ");
  if (strange && WEAPON_TYPE.test(type)) return "strange-weapon";
  return null;
}

/** True when tradable now, when its trade hold ends, or null when it can never be traded. */
function tradability(description: Description): true | Date | null {
  if (description.tradable === 1) return true;
  const hold = lines(description).join("\n").match(TRADABLE_AFTER);
  const until = hold ? new Date(`${hold[1]} ${hold[2]} GMT`) : null;
  return until && !Number.isNaN(until.getTime()) ? until : null;
}

function toNewItem(kind: NewItemKind, asset: Asset, description: Description, tradable: true | Date): NewItem {
  const effect = lines(description)
    .map((line) => line.match(EFFECT_LINE)?.[1])
    .find((value) => value !== undefined);
  const icon = description.icon_url_large || description.icon_url;
  const color = Number.parseInt(description.name_color ?? "", 16);
  return {
    kind,
    assetId: asset.assetid,
    name: description.market_hash_name || description.name || "Unknown item",
    quality: tag(description, "Quality"),
    effect: effect ?? null,
    tradable,
    imageUrl: icon ? ITEM_IMAGE(icon) : null,
    color: Number.isNaN(color) ? null : color,
    defindex: description.actions?.map((action) => action.link?.match(WIKI_DEFINDEX)?.[1]).find(Boolean) ?? null,
    playerClass: tag(description, "Class"),
    slot: tag(description, "Type"),
  };
}

/**
 * Tradable or trade-held items whose asset id is above `after`, oldest first, and the highest asset id seen.
 * TF2 item ids only grow, so a new id means an item that arrived since the last check:
 * unboxed, crafted, bought, traded in, or changed by a tool such as a Name Tag.
 */
export function findNewItems(pages: InventoryPage[], after: bigint): { items: NewItem[]; highest: bigint } {
  let highest = after;
  const items: NewItem[] = [];
  for (const { asset, description } of inventoryItems(pages)) {
    const id = BigInt(asset.assetid);
    if (id > highest) highest = id;
    if (id <= after) continue;
    const kind = classify(description);
    if (!kind) continue;
    // Achievement and promo items that can never be traded are not unboxes.
    const tradable = tradability(description);
    if (tradable !== null) items.push(toNewItem(kind, asset, description, tradable));
  }
  items.sort((a, b) => (BigInt(a.assetId) < BigInt(b.assetId) ? -1 : 1));
  return { items, highest };
}

export function newItemEmbed(
  item: NewItem,
  owner: { name: string; logoUrl: string; inventoryUrl: string },
  showcaseUrl: string | null = null,
): APIEmbed {
  const url = `${owner.inventoryUrl}_2_${item.assetId}`;
  const fields = [];
  // An unusual's effect name links to its preview; any other cosmetic gets its own field.
  if (item.kind === "unusual") {
    const effect = item.effect ?? "None";
    fields.push({ name: "Effect", value: showcaseUrl && item.effect ? `[${effect}](${showcaseUrl})` : effect, inline: true });
  }
  if (showcaseUrl && !(item.kind === "unusual" && item.effect)) {
    fields.push({ name: "Preview", value: `[Link](${showcaseUrl})`, inline: true });
  }

  if (item.quality) fields.push({ name: "Quality", value: item.quality, inline: true });
  // Only a trade hold is worth showing; tradable now is the normal case.
  if (item.tradable instanceof Date) {
    fields.push({ name: "Tradable", value: `After <t:${Math.floor(item.tradable.getTime() / 1000)}:f>`, inline: true });
  }
  return {
    author: { name: owner.name, icon_url: owner.logoUrl, url: owner.inventoryUrl },
    title: `${KIND_LABEL[item.kind]}: ${item.name}`,
    url,
    color: item.color ?? undefined,
    fields,
    image: item.imageUrl ? { url: item.imageUrl } : undefined,
    footer: { text: "มันเปิดกล่องอีกแล้ว" },
    timestamp: new Date().toISOString(),
  };
}

export interface WatermarkStore {
  load(): Promise<bigint | null>;
  save(highest: bigint): Promise<void>;
}

/**
 * Announces new items in each inventory it is given. The first inventory only sets the
 * starting point, so the items already held are never announced. The highest asset id is
 * stored before announcing: a failed save skips the announcement and retries it next time,
 * and a restart never announces an item twice.
 */
export function createNewItemWatcher(options: {
  id: string;
  store: WatermarkStore;
  announce: (items: NewItem[]) => Promise<void>;
}): (pages: InventoryPage[]) => Promise<void> {
  const { id, store, announce } = options;
  let after: bigint | null | undefined;
  return async (pages) => {
    if (after === undefined) after = await store.load();
    if (after === null) {
      const { highest } = findNewItems(pages, -1n);
      await store.save(highest);
      after = highest;
      log(`[${id}] new item check starts after asset ${highest}`);
      return;
    }
    const { items, highest } = findNewItems(pages, after);
    if (highest === after) return;
    await store.save(highest);
    after = highest;
    if (items.length === 0) return;
    log(`[${id}] ${items.length} new item(s): ${items.map((item) => item.name).join(", ")}`);
    await announce(items);
  };
}
