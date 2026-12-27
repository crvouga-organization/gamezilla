import type { Timers } from '@platform/clock-shared/types';
import type { HttpClient } from '@platform/http-client-shared/types';
import type { BatchedSignal, BatchUrgency } from './batched-archive-http';
import { OTLP_ARCHIVE_URLS } from './otlp-archive-sink';

export const TELEMETRY_BATCH_SPACING_MS = 1000;
export const TELEMETRY_BATCH_GATHER_MS = 50;
export const TELEMETRY_BATCH_MAX_BYTES = 4 * 1024 * 1024;

const RESOURCE_FIELDS = {
  traces: 'resourceSpans',
  logs: 'resourceLogs',
} as const;

type Entry = {
  readonly resources: readonly unknown[];
  readonly bytes: number;
  readonly settle: (status: number) => void;
};

function batchedSignal(value: string | null): BatchedSignal | null {
  return value === 'traces' || value === 'logs' ? value : null;
}

function resourcesOf(
  signal: BatchedSignal,
  text: string
): readonly unknown[] | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const resources: unknown = Reflect.get(parsed, RESOURCE_FIELDS[signal]);
    return Array.isArray(resources) ? resources : null;
  } catch {
    return null;
  }
}

function takeDocument(waiting: Entry[]): readonly Entry[] {
  let bytes = 0;
  let count = 0;
  for (const entry of waiting) {
    if (count > 0 && bytes + entry.bytes > TELEMETRY_BATCH_MAX_BYTES) break;
    bytes += entry.bytes;
    count += 1;
  }
  return waiting.splice(0, count);
}

function createSignalQueue(
  signal: BatchedSignal,
  options: TelemetryBatcherOptions
) {
  const waiting: Entry[] = [];
  let timer: unknown;
  let dueAt = Number.POSITIVE_INFINITY;
  let lastWriteAt = Number.NEGATIVE_INFINITY;

  async function writeDocument(entries: readonly Entry[]): Promise<void> {
    let status = 503;
    try {
      const response = await options.archive.fetch(OTLP_ARCHIVE_URLS[signal], {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          [RESOURCE_FIELDS[signal]]: entries.flatMap(
            ({ resources }) => resources
          ),
        }),
      });
      await response.body?.cancel();
      status = response.status;
    } catch (error: unknown) {
      options.onWarn?.('telemetry batch could not be archived', { error });
    }
    for (const entry of entries) entry.settle(status);
  }

  function write(): void {
    timer = undefined;
    dueAt = Number.POSITIVE_INFINITY;
    lastWriteAt = options.now();
    const documents = waiting.length;
    for (let index = 0; index < documents && waiting.length > 0; index++)
      void writeDocument(takeDocument(waiting));
  }

  return (
    entry: Omit<Entry, 'settle'>,
    urgency: BatchUrgency
  ): Promise<number> =>
    new Promise((resolve) => {
      waiting.push({ ...entry, settle: resolve });
      const now = options.now();
      const gathered = now + TELEMETRY_BATCH_GATHER_MS;
      const wanted =
        urgency === 'prompt'
          ? gathered
          : Math.max(gathered, lastWriteAt + TELEMETRY_BATCH_SPACING_MS);
      if (wanted >= dueAt) return;
      options.timers.clearTimeout(timer);
      dueAt = wanted;
      timer = options.timers.setTimeout(write, wanted - now);
    });
}

export type TelemetryBatcherOptions = {
  readonly archive: HttpClient;
  readonly now: () => number;
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly onWarn?: (
    message: string,
    details: Readonly<Record<string, unknown>>
  ) => void;
};

export function createTelemetryBatcher(options: TelemetryBatcherOptions) {
  const queues = {
    traces: createSignalQueue('traces', options),
    logs: createSignalQueue('logs', options),
  };
  return {
    async fetch(request: Request): Promise<Response> {
      const { searchParams } = new URL(request.url);
      const signal = batchedSignal(searchParams.get('signal'));
      if (request.method !== 'POST' || signal === null)
        return new Response(null, { status: 404 });
      const body = await request.arrayBuffer();
      const resources = resourcesOf(signal, new TextDecoder().decode(body));
      if (resources === null) return new Response(null, { status: 400 });
      if (resources.length === 0) return Response.json({});
      const status = await queues[signal](
        { resources, bytes: body.byteLength },
        searchParams.get('urgency') === 'prompt' ? 'prompt' : 'spaced'
      );
      return status === 200
        ? Response.json({})
        : new Response(null, { status });
    },
  };
}
