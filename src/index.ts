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
import type { Source } from "./sources/source.ts";
import { createSteamInventorySource } from "./sources/steam-inventory.ts";
import { createStnSource } from "./sources/stn.ts";

const config = loadConfig();
const db = createDb(config.databaseUrl);

let bot: Bot | null = null;

const zell = {
  id: "zell",
  name: "คลังคุณ zell (tradable)",
  // steamcommunity.com/id/zell_3. The numeric id keeps working if the custom URL changes.
  steamId: "76561198373959881",
  intervalMs: config.zell.intervalMs,
};
const showcaseEffects = createShowcaseEffects();
const zellSource =
  config.zell.enabled &&
  createSteamInventorySource({
    ...zell,
    onInventory: config.zell.newItems
      ? createNewItemWatcher({
          id: zell.id,
          store: createWatermarkStore(db, zell.id),
          announce: async (items) => {
            if (!zellSource) return;
            const owner = {
              name: `${zellSource.ownerName ?? "zell"}'s inventory`,
              logoUrl: zellSource.logoUrl,
              inventoryUrl: `https://steamcommunity.com/profiles/${zell.steamId}/inventory/#440`,
            };
            const effects = items.some((item) => item.effect) ? await showcaseEffects() : [];
            await bot?.notify(items.map((item) => newItemEmbed(item, owner, showcaseUrl(item, effects))));
          },
        })
      : undefined,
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
