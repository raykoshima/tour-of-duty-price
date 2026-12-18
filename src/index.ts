import { createApi } from "./api.ts";
import { API_PORT, loadConfig } from "./config.ts";
import { changeEmbed, sendToWebhooks, summaryEmbeds } from "./discord.ts";
import { Monitor } from "./monitor.ts";
import { createBptfSource } from "./sources/bptf.ts";
import { createManncoSource } from "./sources/mannco.ts";
import { createMerchantSource } from "./sources/merchant.ts";
import { createQuicksellSource } from "./sources/quicksell.ts";
import type { Source } from "./sources/source.ts";
import { createStnSource } from "./sources/stn.ts";

const config = loadConfig();

const sources: Source[] = [
  config.bptf.enabled && createBptfSource(config.bptf.accessToken, config.bptf.intervalMs),
  config.mannco.enabled && createManncoSource(config.mannco.apiKey, config.mannco.intervalMs),
  config.stn.enabled && createStnSource(config.stn.intervalMs),
  config.merchant.enabled && createMerchantSource(config.merchant.intervalMs),
  config.quicksell.enabled && createQuicksellSource(config.quicksell.intervalMs),
].filter((source): source is Source => source !== false);

if (sources.length === 0) throw new Error("Every platform is disabled; enable at least one *_ENABLED");
if (config.webhookUrls.length === 0) console.warn("DISCORD_WEBHOOK_URLS not set: changes are only logged");

const monitor = new Monitor(sources, (changes) => sendToWebhooks(config.webhookUrls, changes.map(changeEmbed)));
const firstRound = monitor.start();

createApi(monitor).listen(API_PORT);
console.log(
  `Monitoring ${sources.map((s) => `${s.id} every ${s.intervalMs / 1000}s`).join(", ")} · internal API on :${API_PORT}`,
);

if (config.notifyOnStart) {
  firstRound
    .then(() => sendToWebhooks(config.webhookUrls, summaryEmbeds(monitor)))
    .catch((error) => console.error(`startup summary failed: ${error}`));
}

// Bun as PID 1 in a container doesn't exit on SIGTERM by default.
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => process.exit(0));
