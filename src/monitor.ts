import { isChanged, type Change } from "./changes.ts";
import { RateLimitedError } from "./http.ts";
import { ITEMS, type ItemId } from "./items.ts";
import type { Quote } from "./price.ts";
import type { Source } from "./sources/source.ts";

export interface Observation {
  quote: Quote;
  /** When the quote last changed or was first seen. */
  since: number;
  checkedAt: number;
}

export interface SourceStatus {
  lastSuccessAt: number | null;
  lastError: string | null;
}

const log = (message: string) => console.log(`${new Date().toISOString()} ${message}`);

/**
 * Polls each source on its own interval and reports changes against the last quote it saw.
 * The first quote per source is the baseline and reports nothing.
 */
export class Monitor {
  private readonly observations = new Map<string, Map<ItemId, Observation>>();
  private readonly statuses = new Map<string, SourceStatus>();

  constructor(
    readonly sources: Source[],
    private readonly onChanges: (changes: Change[]) => Promise<void>,
  ) {
    for (const source of sources) {
      this.observations.set(source.id, new Map());
      this.statuses.set(source.id, { lastSuccessAt: null, lastError: null });
    }
  }

  /** Starts every poll loop; resolves once each source has made its first attempt. */
  start(): Promise<void> {
    return Promise.all(
      this.sources.map(
        (source) => new Promise<void>((firstAttemptDone) => void this.loop(source, firstAttemptDone)),
      ),
    ).then(() => undefined);
  }

  observation(sourceId: string, itemId: ItemId): Observation | undefined {
    return this.observations.get(sourceId)?.get(itemId);
  }

  status(sourceId: string): SourceStatus | undefined {
    return this.statuses.get(sourceId);
  }

  private async loop(source: Source, firstAttemptDone: () => void): Promise<void> {
    for (;;) {
      const delay = await this.poll(source);
      firstAttemptDone();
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

    const changes = this.record(source, quotes);
    if (changes.length > 0) {
      log(`[${source.id}] ${changes.length} change(s)`);
      await this.onChanges(changes).catch((error) => log(`[${source.id}] notify failed: ${error}`));
    }
    return source.intervalMs;
  }

  private record(source: Source, quotes: Map<ItemId, Quote>): Change[] {
    const seen = this.observations.get(source.id)!;
    const now = Date.now();
    const changes: Change[] = [];
    for (const item of ITEMS) {
      const after = quotes.get(item.id);
      if (!after) continue;
      const previous = seen.get(item.id);
      if (previous && isChanged(previous.quote, after)) {
        changes.push({ source, item, before: previous.quote, after });
      }
      const changed = !previous || isChanged(previous.quote, after);
      seen.set(item.id, { quote: after, since: changed ? now : previous.since, checkedAt: now });
    }
    return changes;
  }
}
