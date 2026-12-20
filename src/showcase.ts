import { getJson } from "./http.ts";
import { log } from "./log.ts";
import type { NewItem } from "./new-items.ts";

const SITE = "https://showcase.tf/";
const REFRESH_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;
// The site's firewall refuses User-Agents that don't start like a browser's; this still names the bot.
const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; tour-of-duty-price/0.1)", Accept: "application/json" };

export interface ShowcaseEffect {
  id: string;
  name: string;
  /** "cosmetic" and "taunt" effects can be previewed on those items. */
  category: string;
}

/**
 * A showcase.tf link that shows an unusual cosmetic or taunt with its effect in 3D, or null
 * when the item has no effect, its definition index or class is unknown, or the site has no
 * effect of that name. Team-coloured effects are listed once per team; the first (RED) is used.
 */
export function showcaseUrl(item: NewItem, effects: ShowcaseEffect[]): string | null {
  if (item.kind !== "unusual" || !item.effect || !item.defindex || !item.playerClass) return null;
  const taunt = item.slot?.startsWith("Taunt") ?? false;
  if (!taunt && item.slot !== "Cosmetic") return null;
  const category = taunt ? "taunt" : "cosmetic";
  const effect = effects.find((entry) => entry.category === category && entry.name === item.effect);
  if (!effect) return null;
  const query = new URLSearchParams({ class: item.playerClass.toLowerCase() });
  if (taunt) {
    query.set("taunt", item.defindex);
    query.set("tauntEffect", effect.id);
  } else {
    query.set("cosmetic1", item.defindex);
    query.set("effect1", effect.id);
  }
  return `${SITE}?${query}`;
}

/**
 * showcase.tf's effect list, which maps effect names to the ids its links use. Read at most
 * once a day, so new effects work without a code change. The link is decoration: when the
 * list can't be read, the last one is kept, or an empty one, and the retry waits 10 minutes.
 */
export function createShowcaseEffects(): () => Promise<ShowcaseEffect[]> {
  let effects: ShowcaseEffect[] = [];
  let nextLoadAt = 0;
  return async () => {
    if (Date.now() < nextLoadAt) return effects;
    try {
      const body = await getJson<{ effects?: ShowcaseEffect[] }>("showcase effects", `${SITE}unusual-effects`, {
        headers: HEADERS,
      });
      if (!Array.isArray(body.effects)) throw new Error("showcase effects: unexpected response");
      effects = body.effects;
      nextLoadAt = Date.now() + REFRESH_MS;
    } catch (error) {
      log(`[showcase] effect list not updated: ${error instanceof Error ? error.message : error}`);
      nextLoadAt = Date.now() + RETRY_MS;
    }
    return effects;
  };
}
