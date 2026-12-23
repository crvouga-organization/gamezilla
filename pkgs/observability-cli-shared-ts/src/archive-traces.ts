import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { readUtf8 } from '@pkgs/object-store-root-shared-ts/helpers';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import { mapLimited } from '@pkgs/observability-archive-shared-ts/telemetry-archive';
import {
  assertTelemetryEnvironment,
  HOUR_MS,
  hourPrefix,
  hoursCovering,
  type TelemetrySignal,
} from '@pkgs/observability-archive-shared-ts/telemetry-archive-keys';
import {
  IndexedTraceStore,
  type SpanLoad,
} from '@pkgs/observability-root-shared-ts/indexed';
import type { NarrateSpan } from '@pkgs/observability-root-shared-ts/narrate';
import {
  spansOfText,
  uniqueSpans,
} from '@pkgs/observability-root-shared-ts/ndjson';
import type { TimeRange } from '@pkgs/observability-root-shared-ts/types';

export const ARCHIVE_LOOKBACK_MS = 24 * HOUR_MS;

export const ARCHIVE_RETENTION_MS = 14 * 24 * HOUR_MS;

export const ARCHIVE_EXPORT_LAG_MS = HOUR_MS;

export const ARCHIVE_MAX_OBJECTS = 5_000;

const READ_CONCURRENCY = 16;

export type ArchiveReadOptions = {
  readonly store: ObjectStore;
  readonly environment: string;
  readonly now: () => number;
  readonly lookbackMs?: number;
  readonly maxObjects?: number;
};

export type ArchiveReader = {
  readonly hoursListed: () => readonly number[];
  readonly read: (range: TimeRange | undefined) => Promise<SpanLoad>;
};

type Limits = {
  readonly lookbackMs: number;
  readonly maxObjects: number;
};

function limitsOf(options: ArchiveReadOptions): Limits {
  const lookbackMs = options.lookbackMs ?? ARCHIVE_LOOKBACK_MS;
  const maxObjects = options.maxObjects ?? ARCHIVE_MAX_OBJECTS;
  assert.inRange(
    lookbackMs,
    1,
    ARCHIVE_RETENTION_MS,
    'archive lookback must be positive and within the 14 day retention'
  );
  assert.inRange(
    maxObjects,
    1,
    1_000_000,
    'archive object budget must be positive and bounded'
  );
  return { lookbackMs, maxObjects };
}

function readableRange(
  range: TimeRange | undefined,
  nowMs: number,
  limits: Limits
): TimeRange | null {
  const wanted = range ?? { startMs: nowMs - limits.lookbackMs, endMs: nowMs };
  const startMs = Math.max(wanted.startMs, nowMs - ARCHIVE_RETENTION_MS);
  const endMs = Math.min(wanted.endMs + ARCHIVE_EXPORT_LAG_MS, nowMs);
  return endMs < startMs ? null : { startMs, endMs };
}

export function createArchiveReader(
  options: ArchiveReadOptions,
  signal: TelemetrySignal
): ArchiveReader {
  assertTelemetryEnvironment(options.environment);
  const limits = limitsOf(options);
  const listings = new Map<number, Promise<readonly string[]>>();
  const documents = new Map<string, Promise<readonly NarrateSpan[]>>();
  const listHour = (hourMs: number) => {
    let listing = listings.get(hourMs);
    if (listing === undefined) {
      listing = options.store
        .listKeys(hourPrefix(options.environment, signal, hourMs))
        .then((keys) => keys.filter((key) => key.endsWith('.json')));
      listings.set(hourMs, listing);
    }
    return listing;
  };
  const readKey = (key: string) => {
    let spans = documents.get(key);
    if (spans === undefined) {
      spans = readUtf8(options.store, key).then((text) =>
        text === null ? [] : [...spansOfText(text)]
      );
      documents.set(key, spans);
    }
    return spans;
  };
  return {
    hoursListed: () => [...listings.keys()].sort((a, b) => a - b),
    async read(range) {
      const readable = readableRange(range, options.now(), limits);
      if (readable === null) return { spans: [], partial: false };
      const hours = hoursCovering(readable.startMs, readable.endMs);
      const listed = await mapLimited(hours, READ_CONCURRENCY, listHour);
      const keys = listed.flat().sort();
      const kept = keys.slice(Math.max(0, keys.length - limits.maxObjects));
      const spans = await mapLimited(kept, READ_CONCURRENCY, readKey);
      return {
        spans: uniqueSpans(spans.flat()),
        partial: kept.length < keys.length,
      };
    },
  };
}

export class ArchiveTraceStore extends IndexedTraceStore {
  readonly hoursListed: () => readonly number[];

  constructor(options: ArchiveReadOptions & { readonly source?: string }) {
    const reader = createArchiveReader(options, 'traces');
    super(
      options.source ?? `archive:telemetry/${options.environment}/traces`,
      reader.read
    );
    this.hoursListed = reader.hoursListed;
    assert.nonEmptyString(
      this.source,
      'ArchiveTraceStore source must be named'
    );
  }
}
