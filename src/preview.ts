// Posts sample change embeds to DISCORD_WEBHOOK_URLS so you can check the webhook and the layout.
import { loadConfig } from "./config.ts";
import { changeEmbed, sendToWebhooks } from "./discord.ts";
import { ITEMS } from "./items.ts";
import { createMerchantSource } from "./sources/merchant.ts";
import { createStnSource } from "./sources/stn.ts";

const config = loadConfig();
if (config.webhookUrls.length === 0) throw new Error("Set DISCORD_WEBHOOK_URLS first");

const [craftable, nonCraftable] = ITEMS;
const merchant = createMerchantSource(config.merchant.intervalMs);
const stn = createStnSource(config.stn.intervalMs);

const samples = [
  changeEmbed({
    source: merchant,
    item: nonCraftable,
    before: { price: { currency: "usd", cents: 83 }, stock: 39 },
    after: { price: { currency: "usd", cents: 81 }, stock: 41 },
  }),
  changeEmbed({
    source: stn,
    item: craftable,
    before: { price: { currency: "ref", keys: 0, metal: 36.77 }, stock: 3 },
    after: { price: { currency: "ref", keys: 0, metal: 37.11 }, stock: 2 },
  }),
].map((embed) => ({ ...embed, description: "Preview with sample data, not a real change." }));

await sendToWebhooks(config.webhookUrls, samples);
console.log(`Sent ${samples.length} preview embeds to ${config.webhookUrls.length} webhook(s)`);
