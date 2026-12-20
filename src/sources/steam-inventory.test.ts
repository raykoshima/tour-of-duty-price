import { expect, test } from "bun:test";
import { countTradableTickets, parseAvatarUrl, parseSteamName, type InventoryPage } from "./steam-inventory.ts";

const ticket = (instanceid: string, tradable: number, craftable: boolean) => ({
  classid: "101785317",
  instanceid,
  market_hash_name: "Tour of Duty Ticket",
  tradable,
  descriptions: [
    { value: "Present this ticket in Mann vs. Machine to play Mann Up Mode." },
    ...(craftable ? [] : [{ value: "( Not Usable in Crafting )" }]),
  ],
});
const asset = (assetid: string, instanceid: string, classid = "101785317") => ({ assetid, classid, instanceid, amount: "1" });

test("counts only tradable tickets, split by craftability, across pages", () => {
  const pages: InventoryPage[] = [
    {
      assets: [asset("1", "a"), asset("2", "a"), asset("3", "b"), asset("4", "c"), asset("9", "0", "777")],
      descriptions: [
        ticket("a", 1, true),
        ticket("b", 1, false),
        ticket("c", 0, true),
        { classid: "777", instanceid: "0", market_hash_name: "Mann Co. Supply Crate Key", tradable: 1 },
      ],
    },
    { assets: [asset("5", "b"), asset("6", "d")], descriptions: [ticket("b", 1, false), ticket("d", 0, false)] },
  ];
  const counts = countTradableTickets(pages);
  expect(counts.get("craftable")).toBe(2);
  expect(counts.get("non-craftable")).toBe(2);
});

test("an inventory without tickets counts zero of each", () => {
  const counts = countTradableTickets([{ assets: [], descriptions: [] }]);
  expect([...counts]).toEqual([
    ["craftable", 0],
    ["non-craftable", 0],
  ]);
});

test("reads the full avatar from profile XML and rejects other hosts", () => {
  const url = "https://avatars.fastly.steamstatic.com/22d7865e88ae847a003a945e5cb032e695e1f1f9_full.jpg";
  expect(parseAvatarUrl(`<profile><avatarFull><![CDATA[${url}]]></avatarFull></profile>`)).toBe(url);
  expect(parseAvatarUrl("<avatarFull><![CDATA[https://example.com/a.jpg]]></avatarFull>")).toBeNull();
  expect(parseAvatarUrl("<profile></profile>")).toBeNull();
});

test("reads the Steam name from profile XML", () => {
  expect(parseSteamName("<profile><steamID><![CDATA[open case after this one]]></steamID></profile>")).toBe(
    "open case after this one",
  );
  expect(parseSteamName("<steamID>plain</steamID>")).toBe("plain");
  expect(parseSteamName("<steamID><![CDATA[ ]]></steamID>")).toBeNull();
  expect(parseSteamName("<profile></profile>")).toBeNull();
});
