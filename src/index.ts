import { createApi } from "./api.ts";
import { startBot, type Bot } from "./bot.ts";
import { API_PORT, loadConfig } from "./config.ts";
import { createDb, createMonitorStore, createTokenStore, createWatermarkStore, pruneHistory } from "./db.ts";
import { changeEmbed } from "./embeds.ts";
import { log } from "./log.ts";
import { Monitor } from "./monitor.ts";
import { createNewItemWatcher, newItemEmbed } from "./new-items.ts";
import { createShowcaseEffects, showcaseUrl } from "./showcase.ts";
import { createBptfSource } from "./sources/bptf.ts";
import { createChuniSource } from "./sources/chuni.ts";
import { createManncoSource } from "./sources/mannco.ts";
import { createMerchantSource } from "./sources/merchant.ts";
import { createQuicksellSource } from "./sources/quicksell.ts";
import { faviconUrl, type Source } from "./sources/source.ts";
import {
  createSteamInventorySource,
  createSteamProfile,
  pollInventory,
  type SteamProfile,
} from "./sources/steam-inventory.ts";
import { createStnSource } from "./sources/stn.ts";

const config = loadConfig();
const db = createDb(config.databaseUrl);

let bot: Bot | null = null;
const showcaseEffects = createShowcaseEffects();

/** Watches one account's inventory for new items and posts them under its Steam name and picture. */
function newItemWatcher(id: string, steamId: string, profile: SteamProfile, fallbackName: string) {
  return createNewItemWatcher({
    id,
    store: createWatermarkStore(db, id),
    announce: async (items) => {
      const owner = {
        name: `${profile.name ?? fallbackName}'s inventory`,
        logoUrl: profile.avatarUrl ?? faviconUrl("steamcommunity.com"),
        inventoryUrl: `https://steamcommunity.com/profiles/${steamId}/inventory/#440`,
      };
      const effects = items.some((item) => item.effect) ? await showcaseEffects() : [];
      await bot?.notify(items.map((item) => newItemEmbed(item, owner, showcaseUrl(item, effects))));
    },
  });
}

// steamcommunity.com/id/zell_3. The numeric id keeps working if the custom URL changes.
const zell = { id: "zell", steamId: "76561198373959881" };
const watchedIds = config.inventoryWatch.steamIds;
// zell's check reuses the ticket count's read; every other account is read on its own timer.
const zellWatched = config.zell.enabled && watchedIds.includes(zell.steamId);
const ownTimerIds = watchedIds.filter((steamId) => !(zellWatched && steamId === zell.steamId));
const zellProfile = createSteamProfile(zell.id, zell.steamId);
const zellSource =
  config.zell.enabled &&
  createSteamInventorySource({
    ...zell,
    name: "คลังคุณ zell (tradable)",
    intervalMs: config.zell.intervalMs,
    profile: zellProfile,
    onInventory: zellWatched ? newItemWatcher(zell.id, zell.steamId, zellProfile, "zell") : undefined,
  });

const sources: Source[] = [
  config.bptf.enabled && createBptfSource(config.bptf.accessToken, config.bptf.intervalMs),
  config.mannco.enabled &&
    createManncoSource(config.mannco.apiKey, config.mannco.intervalMs, createTokenStore(db, "mannco.jwt")),
  config.stn.enabled && createStnSource(config.stn.intervalMs),
  config.merchant.enabled && createMerchantSource(config.merchant.intervalMs),
  config.quicksell.enabled && createQuicksellSource(config.quicksell.intervalMs),
  config.chuni.enabled && createChuniSource(config.chuni.intervalMs),
  zellSource,
].filter((source): source is Source => source !== false);
if (sources.length === 0) throw new Error("Every platform is disabled; enable at least one *_ENABLED");

const monitor = new Monitor(sources, createMonitorStore(db), async (changes) => {
  await bot?.notify(changes.map(changeEmbed));
});

if (config.discordBotToken) bot = await startBot(config.discordBotToken, db, monitor);
else log("DISCORD_BOT_TOKEN not set: changes are only recorded and logged");

await monitor.start();

for (const steamId of ownTimerIds) {
  // The id names the account's stored watermark: keep it stable.
  const id = steamId === zell.steamId ? zell.id : `steam-${steamId}`;
  const profile = createSteamProfile(id, steamId);
  const intervalMs = config.inventoryWatch.intervalMs;
  pollInventory({ id, steamId, intervalMs, profile, onInventory: newItemWatcher(id, steamId, profile, "Steam") });
}
if (watchedIds.length === 0) log("INVENTORY_WATCH_STEAM_IDS is empty: no inventory is watched for new items");
else log(`Watching ${watchedIds.join(", ")} for new items`);

const HISTORY_DAYS = 30;
const PRUNE_EVERY_MS = 6 * 60 * 60 * 1000;
async function prune() {
  try {
    const deleted = await pruneHistory(db, HISTORY_DAYS);
    if (deleted > 0) log(`[db] deleted ${deleted} price record(s) older than ${HISTORY_DAYS} days`);
  } catch (error) {
    log(`[db] pruning price history failed: ${error}`);
  }
}
await prune();
setInterval(prune, PRUNE_EVERY_MS);
createApi(monitor).listen(API_PORT);
log(`Monitoring ${sources.map((s) => `${s.id} every ${s.intervalMs / 1000}s`).join(", ")} · internal API on :${API_PORT}`);

// Bun as PID 1 in a container doesn't exit on SIGTERM by default.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => void db.$disconnect().finally(() => process.exit(0)));
}
