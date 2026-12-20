import { expect, test } from "bun:test";
import type { NewItem } from "./new-items.ts";
import { showcaseUrl, type ShowcaseEffect } from "./showcase.ts";

const effects: ShowcaseEffect[] = [
  { id: "437", name: "Gilded Snowflakes", category: "cosmetic" },
  { id: "438", name: "Gilded Snowflakes", category: "cosmetic" },
  { id: "3001", name: "Showstopper", category: "taunt" },
  { id: "13", name: "Burning Flames", category: "cosmetic" },
];

const unusual = (overrides: Partial<NewItem>): NewItem => ({
  kind: "unusual",
  assetId: "1",
  name: "Unusual Breach and Bomb",
  quality: "Unusual",
  effect: "Gilded Snowflakes",
  tradable: true,
  imageUrl: null,
  color: null,
  defindex: "31113",
  playerClass: "Soldier",
  slot: "Cosmetic",
  ...overrides,
});

test("links an unusual cosmetic with the first matching effect id", () => {
  expect(showcaseUrl(unusual({}), effects)).toBe(
    "https://showcase.tf/?class=soldier&cosmetic1=31113&effect1=437",
  );
});

test("links an unusual taunt with a taunt effect only", () => {
  const taunt = unusual({ slot: "Taunt 1", effect: "Showstopper", defindex: "1157", playerClass: "Heavy" });
  expect(showcaseUrl(taunt, effects)).toBe("https://showcase.tf/?class=heavy&taunt=1157&tauntEffect=3001");
  expect(showcaseUrl({ ...taunt, effect: "Burning Flames" }, effects)).toBeNull();
});

test("links a cosmetic without an effect as the plain item", () => {
  const hat = unusual({ kind: "cosmetic", name: "Crabe de Chapeau", effect: null, defindex: "31117", playerClass: "Spy" });
  expect(showcaseUrl(hat, effects)).toBe("https://showcase.tf/?class=spy&cosmetic1=31117");
});

test("no link for an unknown effect, without a defindex, or outside cosmetics and taunts", () => {
  expect(showcaseUrl(unusual({ effect: "Nonexistent Effect" }), effects)).toBeNull();
  expect(showcaseUrl(unusual({ defindex: null }), effects)).toBeNull();
  const unusualifier = { name: "Unusual Taunt: The Fubar Fanfare Unusualifier", effect: "Showstopper" };
  expect(showcaseUrl(unusual({ ...unusualifier, slot: "Taunt 1" }), effects)).toBeNull();
  expect(showcaseUrl(unusual({ ...unusualifier, slot: "Cosmetic" }), effects)).toBeNull();
  expect(showcaseUrl(unusual({ slot: "Melee weapon" }), effects)).toBeNull();
  expect(showcaseUrl(unusual({ kind: "strange-part", slot: "Strange Part", effect: null }), effects)).toBeNull();
});
