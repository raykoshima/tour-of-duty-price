import type { TokenStore } from "../db.ts";
import { getJson, HttpError } from "../http.ts";
import { ITEMS, type ItemId } from "../items.ts";
import { log } from "../log.ts";
import type { Quote } from "../price.ts";
import { faviconUrl, type Source } from "./source.ts";

const BASE_URL = "https://api.mannco.store";

const MANNCO_ITEMS: Record<ItemId, { id: number; slug: string }> = {
  craftable: { id: 370, slug: "440-tour-of-duty-ticket" },
  "non-craftable": { id: 1575, slug: "440-uncraftable-tour-of-duty-ticket" },
};

interface Envelope<T> {
  err: boolean;
  content: T;
}

export function createManncoSource(apiKey: string, intervalMs: number, tokens: TokenStore): Source {
  // The login endpoint is tightly rate limited, so one JWT is stored and reused across restarts
  // until the API rejects it. undefined = not read from the store yet.
  let jwt: string | null | undefined;

  async function currentJwt(): Promise<string> {
    if (jwt === undefined) jwt = await tokens.load();
    if (!jwt) {
      jwt = await login();
      await tokens.save(jwt);
      log("[mannco] logged in, token saved to the database");
    }
    return jwt;
  }

  async function login(): Promise<string> {
    const body = await getJson<Envelope<{ jwt: string }>>("mannco login", `${BASE_URL}/user/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey }),
    });
    if (body.err || !body.content?.jwt) throw new Error("mannco login: no JWT in response");
    return body.content.jwt;
  }

  async function call<T>(label: string, path: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const token = await currentJwt();
      try {
        const body = await getJson<Envelope<T>>(label, `${BASE_URL}${path}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (body.err) throw new Error(`${label}: ${JSON.stringify(body.content).slice(0, 200)}`);
        return body.content;
      } catch (error) {
        const authRejected = error instanceof HttpError && (error.status === 401 || error.status === 403);
        if (!authRejected || attempt > 0) throw error;
        jwt = null;
      }
    }
  }

  return {
    id: "mannco",
    name: "Mannco.store",
    logoUrl: faviconUrl("mannco.store"),
    tracksPrice: true,
    tracksStock: true,
    intervalMs,
    itemUrl: (item) => `https://mannco.store/item/${MANNCO_ITEMS[item.id].slug}`,
    async fetchQuotes() {
      const quotes = new Map<ItemId, Quote>();
      for (const item of ITEMS) {
        const { id } = MANNCO_ITEMS[item.id];
        // Listings come sorted by price ascending, so the first one is the cheapest.
        const listings = await call<{ informations: { price: number }[] }>(
          "mannco listings",
          `/item/listing/${id}?count=1&page=0&game=440`,
        );
        const { count } = await call<{ count: number }>("mannco listing count", `/item/listing/count/${id}`);
        const cheapest = listings.informations[0];
        quotes.set(item.id, { price: cheapest ? { currency: "usd", cents: cheapest.price } : null, stock: count });
      }
      return quotes;
    },
  };
}
