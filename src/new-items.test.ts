import { expect, test } from "bun:test";
import { classify, createNewItemWatcher, findNewItems, newItemEmbed, type NewItem } from "./new-items.ts";
import type { Description, InventoryPage } from "./sources/steam-inventory.ts";

const item = (
  classid: string,
  name: string,
  quality: string,
  type: string,
  extra: Partial<Description> = {},
): Description => ({
  classid,
  instanceid: "0",
  market_hash_name: name,
  name,
  type: `Level 1 ${type}`,
  name_color: "8650AC",
  icon_url: "icon",
  tradable: 1,
  tags: [
    { category: "Quality", localized_tag_name: quality },
    { category: "Type", localized_tag_name: type },
  ],
  ...extra,
});

const unusualHat = item("1", "Unusual Brain-Warming Wear", "Unusual", "Cosmetic", {
  actions: [{ link: "http://wiki.teamfortress.com/scripts/itemredirect.php?id=30827&lang=en_US" }],
  descriptions: [{ value: "Mercenary Grade Hat" }, { value: "★ Unusual Effect: Blessed Snowflakes" }],
});
const headtaker = item("2", "Unusual Horseless Headless Horsemann's Headtaker", "Unusual", "Melee weapon");
const strangePart = item("3", "Strange Part: Engineers Killed", "Unique", "Strange Part", {
  tradable: 0,
  descriptions: [{ value: "\nTradable After: Friday, December 25, 2026 (8:00:00) GMT" }],
});
const uniqueHat = item("4", "Crabe de Chapeau", "Unique", "Cosmetic");
const strangeWeapon = item("5", "Strange Degreaser", "Strange", "Primary weapon", {
  type: "Strange Flame Thrower - Kills: 0",
});
const strangeGenuineWeapon = item("6", "Strange Genuine Sun-on-a-Stick", "Genuine", "Melee weapon", {
  type: "Strange Bat - Kills: 0",
});
const uniqueWeapon = item("7", "Degreaser", "Unique", "Primary weapon");
const key = item("8", "Mann Co. Supply Crate Key", "Unique", "Tool");
const unusualifier = item("10", "Unusual Taunt: The Fubar Fanfare Unusualifier", "Unusual", "Unusualifier", {
  descriptions: [{ value: "★ Unusual Effect: Showstopper" }],
});
const achievementCosmetic = item("9", "Strange Spirit of Giving", "Strange", "Cosmetic", {
  tradable: 0,
  descriptions: [{ value: "( Not Tradable or Marketable )" }],
});

test("sorts items into the announced groups", () => {
  expect(classify(unusualHat)).toBe("unusual");
  expect(classify(headtaker)).toBeNull();
  expect(classify(unusualifier)).toBe("unusual");
  expect(classify(strangePart)).toBe("strange-part");
  expect(classify(uniqueHat)).toBe("cosmetic");
  expect(classify(achievementCosmetic)).toBe("cosmetic");
  expect(classify(strangeWeapon)).toBe("strange-weapon");
  expect(classify(strangeGenuineWeapon)).toBe("strange-weapon");
  expect(classify(uniqueWeapon)).toBeNull();
  expect(classify(key)).toBeNull();
});

const page = (pairs: [string, Description][]): InventoryPage => ({
  assets: pairs.map(([assetid, d]) => ({ assetid, classid: d.classid, instanceid: "0", amount: "1" })),
  descriptions: pairs.map(([, d]) => d),
});

test("finds announced items above the watermark, oldest first, skipping ones that can never be traded", () => {
  const pages = [
    page([
      ["100", uniqueHat],
      ["305", strangePart],
      ["301", unusualHat],
      ["302", headtaker],
      ["303", key],
      ["304", achievementCosmetic],
    ]),
  ];
  const { items, highest } = findNewItems(pages, 200n);
  expect(highest).toBe(305n);
  expect(items.map((i) => [i.assetId, i.kind])).toEqual([
    ["301", "unusual"],
    ["305", "strange-part"],
  ]);
  expect(items[0]!.effect).toBe("Blessed Snowflakes");
  expect(items[0]!.defindex).toBe("30827");
  expect(items[0]!.tradable).toBe(true);
  expect(items[1]!.tradable).toEqual(new Date("2026-12-25T08:00:00Z"));
});

test("embed shows the effect, a trade hold only when there is one, the image and a link to the item", () => {
  const { items } = findNewItems([page([["301", unusualHat], ["305", strangePart]])], 0n);
  const owner = { name: "zell", logoUrl: "https://logo", inventoryUrl: "https://steamcommunity.com/profiles/1/inventory/#440" };
  const unusual = newItemEmbed(items[0]!, owner);
  expect(unusual.title).toBe("New Unusual: Unusual Brain-Warming Wear");
  expect(unusual.url).toBe("https://steamcommunity.com/profiles/1/inventory/#440_2_301");
  expect(unusual.fields).toContainEqual({ name: "Effect", value: "Blessed Snowflakes", inline: true });
  expect(unusual.fields?.some((f) => f.name === "Tradable")).toBe(false);
  const plain = newItemEmbed(items[1]!, owner, "https://showcase.tf/?x=2");
  expect(plain.fields).toContainEqual({ name: "Preview", value: "[Link](https://showcase.tf/?x=2)", inline: true });
  const linked = newItemEmbed(items[0]!, owner, "https://showcase.tf/?x=1");
  expect(linked.fields?.some((f) => f.name === "Preview")).toBe(false);
  expect(linked.fields).toContainEqual({ name: "Effect", value: "[Blessed Snowflakes](https://showcase.tf/?x=1)", inline: true });
  expect(unusual.footer?.text).toBe("มันเปิดกล่องอีกแล้ว");
  expect(unusual.image?.url).toBe("https://community.steamstatic.com/economy/image/icon/360fx360f");
  const part = newItemEmbed(items[1]!, owner);
  expect(part.fields?.some((f) => f.name === "Effect")).toBe(false);
  expect(part.fields).toContainEqual({ name: "Tradable", value: "After <t:1798185600:f>", inline: true });
});

function memoryStore(initial: bigint | null) {
  const state = { value: initial, failSave: false };
  return {
    state,
    store: {
      load: async () => state.value,
      save: async (value: bigint) => {
        if (state.failSave) throw new Error("db down");
        state.value = value;
      },
    },
  };
}

test("the first inventory only sets the start; later items are announced once", async () => {
  const { state, store } = memoryStore(null);
  const announced: NewItem[][] = [];
  const watch = createNewItemWatcher({ id: "t", store, announce: async (items) => void announced.push(items) });

  await watch([page([["10", unusualHat]])]);
  expect(announced).toEqual([]);
  expect(state.value).toBe(10n);

  await watch([page([["10", unusualHat], ["11", uniqueHat]])]);
  await watch([page([["10", unusualHat], ["11", uniqueHat]])]);
  expect(announced.map((batch) => batch.map((i) => i.assetId))).toEqual([["11"]]);
});

test("a failed save announces nothing, and the items are announced on the next check", async () => {
  const { state, store } = memoryStore(10n);
  const announced: string[] = [];
  const watch = createNewItemWatcher({
    id: "t",
    store,
    announce: async (items) => void announced.push(...items.map((i) => i.assetId)),
  });
  state.failSave = true;
  await expect(watch([page([["11", uniqueHat]])])).rejects.toThrow("db down");
  expect(announced).toEqual([]);
  state.failSave = false;
  await watch([page([["11", uniqueHat]])]);
  expect(announced).toEqual(["11"]);
});
