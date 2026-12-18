import { Elysia } from "elysia";
import { ITEMS, type Item } from "./items.ts";
import type { Monitor } from "./monitor.ts";
import { formatPrice } from "./price.ts";

function itemView(monitor: Monitor, item: Item) {
  return {
    id: item.id,
    name: item.name,
    sku: item.sku,
    sources: monitor.sources.map((source) => {
      const observation = monitor.observation(source.id, item.id);
      const price = observation?.quote.price ?? null;
      return {
        source: source.id,
        name: source.name,
        url: source.itemUrl(item),
        price: source.tracksPrice ? price && { ...price, display: formatPrice(price) } : undefined,
        stock: source.tracksStock ? (observation?.quote.stock ?? null) : undefined,
        changedAt: observation ? new Date(observation.since).toISOString() : null,
        checkedAt: observation?.checkedAt ? new Date(observation.checkedAt).toISOString() : null,
      };
    }),
  };
}

export function createApi(monitor: Monitor) {
  return new Elysia()
    .get("/", () => ({
      name: "tour-of-duty-price",
      endpoints: ["/health", "/prices", "/prices/:item", "/sources"],
      items: ITEMS.map((item) => item.id),
    }))
    .get("/health", () => ({ ok: true }))
    .get("/prices", () => ITEMS.map((item) => itemView(monitor, item)))
    .get("/prices/:item", ({ params, status }) => {
      const item = ITEMS.find((candidate) => candidate.id === params.item);
      if (!item) return status(404, { error: `Unknown item. Use one of: ${ITEMS.map((i) => i.id).join(", ")}` });
      return itemView(monitor, item);
    })
    .get("/sources", () =>
      monitor.sources.map((source) => {
        const status = monitor.status(source.id);
        return {
          id: source.id,
          name: source.name,
          intervalSeconds: source.intervalMs / 1000,
          tracksPrice: source.tracksPrice,
          tracksStock: source.tracksStock,
          lastSuccessAt: status?.lastSuccessAt ? new Date(status.lastSuccessAt).toISOString() : null,
          lastError: status?.lastError ?? null,
        };
      }),
    );
}
