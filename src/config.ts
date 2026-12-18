const WEBHOOK_PATTERN = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;

// STN allows 20 requests per hour per IP and each poll requests both items.
const STN_MIN_INTERVAL_SECONDS = 360;

export interface Config {
  port: number;
  webhookUrls: string[];
  bptfAccessToken: string | null;
  manncoApiKey: string | null;
  pollIntervalMs: number;
  stnPollIntervalMs: number;
  notifyOnStart: boolean;
}

function numberEnv(name: string, fallback: number, min: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min) throw new Error(`${name} must be a number >= ${min}`);
  return value;
}

export function loadConfig(): Config {
  const webhookUrls = (process.env.DISCORD_WEBHOOK_URLS ?? "").split(/[\s,]+/).filter(Boolean);
  webhookUrls.forEach((url, index) => {
    if (!WEBHOOK_PATTERN.test(url)) throw new Error(`DISCORD_WEBHOOK_URLS entry #${index + 1} is not a Discord webhook URL`);
  });
  return {
    port: numberEnv("PORT", 3000, 1),
    webhookUrls,
    bptfAccessToken: process.env.BPTF_ACCESS_TOKEN?.trim() || null,
    manncoApiKey: process.env.MANNCO_API_KEY?.trim() || null,
    pollIntervalMs: numberEnv("POLL_INTERVAL_SECONDS", 10, 5) * 1000,
    stnPollIntervalMs: numberEnv("STN_POLL_INTERVAL_SECONDS", 400, STN_MIN_INTERVAL_SECONDS) * 1000,
    notifyOnStart: (process.env.NOTIFY_ON_START ?? "true").trim().toLowerCase() !== "false",
  };
}
