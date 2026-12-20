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

test("no link without an effect, a known effect, a defindex, or a cosmetic or taunt slot", () => {
  expect(showcaseUrl(unusual({ effect: null }), effects)).toBeNull();
  expect(showcaseUrl(unusual({ effect: "Nonexistent Effect" }), effects)).toBeNull();
  expect(showcaseUrl(unusual({ defindex: null }), effects)).toBeNull();
  expect(showcaseUrl(unusual({ slot: "Melee weapon" }), effects)).toBeNull();
  expect(showcaseUrl(unusual({ kind: "cosmetic" }), effects)).toBeNull();
});
