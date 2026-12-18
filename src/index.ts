import { createApi } from "./api.ts";
import { loadConfig } from "./config.ts";
import { changeEmbed, sendToWebhooks, summaryEmbeds } from "./discord.ts";
import { Monitor } from "./monitor.ts";
import { createBptfSource } from "./sources/bptf.ts";
import { createManncoSource } from "./sources/mannco.ts";
import { createMerchantSource } from "./sources/merchant.ts";
import type { Source } from "./sources/source.ts";
import { createStnSource } from "./sources/stn.ts";

const config = loadConfig();

const sources: Source[] = [];
if (config.bptfAccessToken) sources.push(createBptfSource(config.bptfAccessToken, config.pollIntervalMs));
else console.warn("BPTF_ACCESS_TOKEN not set: backpack.tf disabled");
if (config.manncoApiKey) sources.push(createManncoSource(config.manncoApiKey, config.pollIntervalMs));
else console.warn("MANNCO_API_KEY not set: Mannco.store disabled");
sources.push(createStnSource(config.stnPollIntervalMs), createMerchantSource(config.pollIntervalMs));

if (config.webhookUrls.length === 0) console.warn("DISCORD_WEBHOOK_URLS not set: changes are only logged");

const monitor = new Monitor(sources, (changes) => sendToWebhooks(config.webhookUrls, changes.map(changeEmbed)));
const firstRound = monitor.start();

createApi(monitor).listen(config.port);
console.log(`API listening on :${config.port} · sources: ${sources.map((s) => s.id).join(", ")}`);

if (config.notifyOnStart) {
  firstRound
    .then(() => sendToWebhooks(config.webhookUrls, summaryEmbeds(monitor)))
    .catch((error) => console.error(`startup summary failed: ${error}`));
}

// Bun as PID 1 in a container doesn't exit on SIGTERM by default.
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => process.exit(0));
