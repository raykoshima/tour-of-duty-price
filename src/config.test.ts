import { afterEach, expect, test } from "bun:test";
import { loadConfig } from "./config.ts";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

function withEnv(values: Record<string, string>) {
  process.env = { DATABASE_URL: "postgresql://x", BPTF_ENABLED: "false", MANNCO_ENABLED: "false", ...values };
  return loadConfig();
}

test("reads the watched SteamID64s, trimmed and without repeats", () => {
  const config = withEnv({ INVENTORY_WATCH_STEAM_IDS: " 76561198373959881, 76561198797390137,76561198373959881, " });
  expect(config.inventoryWatch.steamIds).toEqual(["76561198373959881", "76561198797390137"]);
  expect(config.inventoryWatch.intervalMs).toBe(300_000);
});

test("watches nothing when unset", () => {
  expect(withEnv({}).inventoryWatch.steamIds).toEqual([]);
});

test("rejects ids that are not SteamID64s, such as custom URLs", () => {
  expect(() => withEnv({ INVENTORY_WATCH_STEAM_IDS: "76561198373959881,zell_3" })).toThrow("not zell_3");
  expect(() => withEnv({ INVENTORY_WATCH_POLL_INTERVAL_SECONDS: "30" })).toThrow(">= 60");
});
