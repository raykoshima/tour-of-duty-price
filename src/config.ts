/** The HTTP API is internal (healthcheck, `docker compose exec`), so the port is fixed. */
export const API_PORT = 3000;

interface Platform {
  enabled: boolean;
  intervalMs: number;
}

export interface Config {
  databaseUrl: string;
  discordBotToken: string | null;
  bptf: Platform & { accessToken: string };
  mannco: Platform & { apiKey: string };
  stn: Platform;
  merchant: Platform;
  quicksell: Platform;
  chuni: Platform;
  zell: Platform & { newItems: boolean };
  /** The accounts listed in index.ts that are watched only for new items. */
  otherInventories: Platform;
}

function env(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = env(name)?.toLowerCase();
  if (raw === undefined) return fallback;
  if (["true", "1", "yes", "on"].includes(raw)) return true;
  if (["false", "0", "no", "off"].includes(raw)) return false;
  throw new Error(`${name} must be true or false`);
}

function intervalMs(name: string, fallbackSeconds: number, minSeconds: number): number {
  const raw = env(name);
  if (raw === undefined) return fallbackSeconds * 1000;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < minSeconds) throw new Error(`${name} must be a number of seconds >= ${minSeconds}`);
  return value * 1000;
}

function platform(prefix: string, defaultSeconds: number, minSeconds: number): Platform {
  return {
    enabled: bool(`${prefix}_ENABLED`, true),
    intervalMs: intervalMs(`${prefix}_POLL_INTERVAL_SECONDS`, defaultSeconds, minSeconds),
  };
}

function secret(name: string, platform: Platform): string {
  const value = env(name);
  if (platform.enabled && !value) throw new Error(`${name} is required while ${name.split("_")[0]}_ENABLED=true`);
  return value ?? "";
}

export function loadConfig(): Config {
  const databaseUrl = env("DATABASE_URL");
  if (!databaseUrl) throw new Error("DATABASE_URL is required");

  // Minimums follow each site's rate limit; every poll requests both tickets.
  const bptf = platform("BPTF", 30, 10); // short bursts only, Retry-After ~6s
  const mannco = platform("MANNCO", 10, 5); // 60 listing requests per minute
  const stn = platform("STN", 400, 360); // 20 requests per hour per IP
  const merchant = platform("MERCHANT", 10, 5); // one request covers both tickets
  const quicksell = platform("QUICKSELL", 10, 5); // one request covers both tickets
  const chuni = platform("CHUNI", 10, 5); // one request covers both tickets
  const zell = platform("ZELL", 300, 60); // Steam limits inventory requests hard; one per 2,000 items held
  const otherInventories = platform("OTHER_INVENTORIES", 300, 60); // same Steam limit, per account

  return {
    databaseUrl,
    discordBotToken: env("DISCORD_BOT_TOKEN") ?? null,
    bptf: { ...bptf, accessToken: secret("BPTF_ACCESS_TOKEN", bptf) },
    mannco: { ...mannco, apiKey: secret("MANNCO_API_KEY", mannco) },
    stn,
    merchant,
    quicksell,
    chuni,
    zell: { ...zell, newItems: bool("ZELL_NEW_ITEMS_ENABLED", true) },
    otherInventories,
  };
}
