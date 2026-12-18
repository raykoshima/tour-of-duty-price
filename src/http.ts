const USER_AGENT = "tour-of-duty-price/0.1";
const TIMEOUT_MS = 15_000;
const DEFAULT_RETRY_MS = 60_000;

export class RateLimitedError extends Error {
  constructor(label: string, readonly retryAfterMs: number) {
    super(`${label}: rate limited, retry in ${Math.ceil(retryAfterMs / 1000)}s`);
  }
}

export class HttpError extends Error {
  constructor(label: string, readonly status: number, body: string) {
    super(`${label}: HTTP ${status} ${body.slice(0, 200)}`);
  }
}

function retryAfterMs(res: Response, body: string): number {
  const retryAfter = Number(res.headers.get("retry-after"));
  if (retryAfter > 0) return retryAfter * 1000;
  const reset = Number(res.headers.get("x-ratelimit-reset") ?? res.headers.get("ratelimit-reset"));
  if (reset > 1e9) return Math.max(reset * 1000 - Date.now(), 1000);
  if (reset > 0) return reset * 1000;
  const inBody = body.match(/(\d+)\s*seconds?/i);
  return inBody ? Number(inBody[1]) * 1000 : DEFAULT_RETRY_MS;
}

/**
 * fetch with a timeout that turns 429 into RateLimitedError and other non-2xx into HttpError.
 * `label` names the call in errors, so URLs holding tokens never reach the logs.
 */
export async function request(label: string, url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: { "User-Agent": USER_AGENT, Accept: "application/json, text/html", ...init.headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.ok) return res;
  const body = await res.text();
  if (res.status === 429) throw new RateLimitedError(label, retryAfterMs(res, body));
  throw new HttpError(label, res.status, body);
}

export async function getJson<T>(label: string, url: string, init?: RequestInit): Promise<T> {
  return (await request(label, url, init)).json() as Promise<T>;
}
