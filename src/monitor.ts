import { isAnnounced, isChanged, type Change } from "./changes.ts";
import type { MonitorStore } from "./db.ts";
import { RateLimitedError } from "./http.ts";
import { ITEMS, type ItemId } from "./items.ts";
import { log } from "./log.ts";
import type { Quote } from "./price.ts";
import type { Source } from "./sources/source.ts";

export interface Observation {
  quote: Quote;
  /** When this price and stock were first recorded. */
  since: number;
  /** Last successful check in this process; null for a baseline loaded from the database. */
  checkedAt: number | null;
}

export interface SourceStatus {
  lastSuccessAt: number | null;
  lastError: string | null;
}

/** Longest wait honoured for a stored next-poll time, in case the clock or config moved. */
const MAX_RESUME_WAIT_MS = 60 * 60 * 1000;

/**
 * Polls each source on its own interval and reports changes against the last recorded quote.
 * The baseline comes from the store, so changes made while the service was down are reported
 * on the first poll. A pair with no record yet is recorded silently. Each source's next poll
 * time is stored too, so a restart waits out the interval or a rate-limit backoff instead of
 * polling straight away.
 */
export class Monitor {
  private readonly observations = new Map<string, Map<ItemId, Observation>>();
  private readonly statuses = new Map<string, SourceStatus>();

  constructor(
    readonly sources: Source[],
    private readonly store: MonitorStore,
    private readonly onChanges: (changes: Change[]) => Promise<void>,
  ) {
    for (const source of sources) {
      this.observations.set(source.id, new Map());
      this.statuses.set(source.id, { lastSuccessAt: null, lastError: null });
    }
  }

  async start(): Promise<void> {
    const stored = await this.store.latest();
    for (const [sourceId, items] of stored) {
      const seen = this.observations.get(sourceId);
      if (!seen) continue;
      for (const [itemId, { quote, observedAt }] of items) {
        seen.set(itemId, { quote, since: observedAt.getTime(), checkedAt: null });
      }
    }
    const nextPolls = await this.store.nextPolls();
    for (const source of this.sources) {
      const wait = Math.min((nextPolls.get(source.id)?.getTime() ?? 0) - Date.now(), MAX_RESUME_WAIT_MS);
      if (wait > 0) log(`[${source.id}] next check in ${Math.ceil(wait / 1000)}s, as scheduled before the restart`);
      void this.loop(source, Math.max(wait, 0));
    }
  }

  observation(sourceId: string, itemId: ItemId): Observation | undefined {
    return this.observations.get(sourceId)?.get(itemId);
  }

  status(sourceId: string): SourceStatus | undefined {
    return this.statuses.get(sourceId);
  }

  private async loop(source: Source, firstWaitMs: number): Promise<never> {
    await Bun.sleep(firstWaitMs);
    for (;;) {
      const delay = await this.poll(source);
      await this.store
        .saveNextPoll(source.id, new Date(Date.now() + delay))
        .catch((error) => log(`[${source.id}] saving next check time failed: ${error}`));
      await Bun.sleep(delay);
    }
  }

  /** One poll; returns how long to wait before the next. */
  private async poll(source: Source): Promise<number> {
    const status = this.statuses.get(source.id)!;
    let quotes: Map<ItemId, Quote>;
    try {
      quotes = await source.fetchQuotes();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (status.lastError !== message) log(`[${source.id}] ${message}`);
      status.lastError = message;
      return error instanceof RateLimitedError ? Math.max(source.intervalMs, error.retryAfterMs) : source.intervalMs;
    }
    if (status.lastError) log(`[${source.id}] recovered`);
    status.lastError = null;
    status.lastSuccessAt = Date.now();

    const changes = await this.record(source, quotes);
    if (changes.length > 0) {
      log(`[${source.id}] ${changes.length} change(s)`);
      await this.onChanges(changes).catch((error) => log(`[${source.id}] notify failed: ${error}`));
    }
    return source.intervalMs;
  }

  private async record(source: Source, quotes: Map<ItemId, Quote>): Promise<Change[]> {
    const seen = this.observations.get(source.id)!;
    const now = Date.now();
    const changes: Change[] = [];
    for (const item of ITEMS) {
      const after = quotes.get(item.id);
      if (!after) continue;
      const previous = seen.get(item.id);
      if (previous && !isChanged(previous.quote, after)) {
        previous.checkedAt = now;
        continue;
      }
      try {
        await this.store.save(source.id, item.id, after, new Date(now));
      } catch (error) {
        // Keep the old baseline so the change is retried and announced on the next poll.
        log(`[${source.id}] saving ${item.id} failed: ${error}`);
        continue;
      }
      seen.set(item.id, { quote: after, since: now, checkedAt: now });
      if (!previous) continue;
      const change = { source, item, before: previous.quote, after };
      if (isAnnounced(change)) changes.push(change);
    }
    return changes;
  }
}
