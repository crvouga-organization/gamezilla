import type { Timers } from '@platform/clock-shared/types';
import {
  createTelemetryParts,
  type TelemetryBatchStorage,
  type TelemetryDocument,
  type TelemetryParts,
} from './archive-parts';
import type { BatchedSignal } from './batched-archive-http';

export const TELEMETRY_SAVE_SPACING_MS = 1000;

const RESOURCE_FIELDS = {
  traces: 'resourceSpans',
  logs: 'resourceLogs',
} as const;

type Waiting = {
  readonly records: readonly Uint8Array[];
  readonly settle: (isSaved: boolean) => void;
};

type WarnLogger = (
  message: string,
  details: Readonly<Record<string, unknown>>
) => void;

export type TelemetryBatcherOptions = {
  readonly storage: TelemetryBatchStorage;
  readonly write: (document: TelemetryDocument) => Promise<void>;
  readonly now: () => number;
  readonly timers: Pick<Timers, 'setTimeout'>;
  readonly createId: () => string;
  readonly onWarn?: WarnLogger;
};

function batchedSignal(value: string | null): BatchedSignal | null {
  return value === 'traces' || value === 'logs' ? value : null;
}

function recordsOf(
  signal: BatchedSignal,
  text: string
): readonly Uint8Array[] | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const records: unknown = Reflect.get(parsed, RESOURCE_FIELDS[signal]);
    if (!Array.isArray(records)) return null;
    const encoder = new TextEncoder();
    return records.map((record) => encoder.encode(JSON.stringify(record)));
  } catch {
    return null;
  }
}

function createSavesTogether(
  parts: TelemetryParts,
  options: Pick<TelemetryBatcherOptions, 'now' | 'timers' | 'onWarn'>
) {
  const waiting: Waiting[] = [];
  let isDue = false;
  let lastSaveAt = Number.NEGATIVE_INFINITY;

  async function save(): Promise<void> {
    isDue = false;
    lastSaveAt = options.now();
    const together = waiting.splice(0);
    let isSaved = false;
    try {
      isSaved = await parts.save(together.flatMap(({ records }) => records));
    } catch (error: unknown) {
      options.onWarn?.('telemetry could not be kept', { error });
    }
    for (const { settle } of together) settle(isSaved);
  }

  return (records: readonly Uint8Array[]): Promise<boolean> =>
    new Promise((settle) => {
      waiting.push({ records, settle });
      if (isDue) return;
      isDue = true;
      const waitMs = lastSaveAt + TELEMETRY_SAVE_SPACING_MS - options.now();
      if (waitMs <= 0) void save();
      else options.timers.setTimeout(() => void save(), waitMs);
    });
}

export function createTelemetryBatcher(options: TelemetryBatcherOptions) {
  const lane = (signal: BatchedSignal) => {
    const parts = createTelemetryParts({
      ...options,
      signal,
      field: RESOURCE_FIELDS[signal],
    });
    return { parts, keep: createSavesTogether(parts, options) };
  };
  const lanes = { traces: lane('traces'), logs: lane('logs') };
  return {
    async fetch(request: Request): Promise<Response> {
      const signal = batchedSignal(
        new URL(request.url).searchParams.get('signal')
      );
      if (request.method !== 'POST' || signal === null)
        return new Response(null, { status: 404 });
      const records = recordsOf(signal, await request.text());
      if (records === null) return new Response(null, { status: 400 });
      if (records.length === 0) return Response.json({});
      return (await lanes[signal].keep(records))
        ? Response.json({})
        : new Response(null, { status: 503 });
    },
    async flush(): Promise<void> {
      const flushed = await Promise.allSettled([
        lanes.traces.parts.flush(),
        lanes.logs.parts.flush(),
      ]);
      for (const outcome of flushed)
        if (outcome.status === 'rejected')
          options.onWarn?.('telemetry could not be archived', {
            error: outcome.reason,
          });
    },
  };
}
