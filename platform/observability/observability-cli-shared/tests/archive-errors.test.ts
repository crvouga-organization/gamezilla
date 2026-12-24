import { describe, expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { writeTelemetryDocument } from '@platform/observability-archive-shared/telemetry-archive';
import { ArchiveTraceStore } from '@platform/observability-cli-shared/archive-traces';
import { parseArgs } from '@platform/observability-cli-shared/args';
import { runCommand } from '@platform/observability-cli-shared/commands';

const ENV = 'prd';

type Planted = {
  readonly id: string;
  readonly atMs: number;
  readonly error: boolean;
  readonly name?: string;
  readonly message?: string;
  readonly events?: readonly unknown[];
};

function nanos(ms: number): string {
  return `${String(ms)}000000`;
}

function documentOf(item: Planted) {
  return {
    resourceSpans: [
      {
        resource: {
          attributes: [
            {
              key: 'deployment.environment.name',
              value: { stringValue: ENV },
            },
          ],
        },
        scopeSpans: [
          {
            spans: [
              {
                traceId: item.id,
                spanId: '00000000000000aa',
                name:
                  item.name ?? (item.error ? 'outbox.drain' : 'worker.fetch'),
                startTimeUnixNano: nanos(item.atMs),
                endTimeUnixNano: nanos(item.atMs + 3),
                status: item.error
                  ? { code: 2, message: item.message ?? 'drain failed' }
                  : { code: 1 },
                events: item.events ?? [],
              },
            ],
          },
        ],
      },
    ],
  };
}

async function archiveWith(
  items: readonly Planted[],
  nowMs: number
): Promise<ArchiveTraceStore> {
  const store = new ObjectStoreImplInMemory();
  for (const [index, item] of items.entries()) {
    await writeTelemetryDocument(store, {
      environment: ENV,
      signal: 'traces',
      atMs: item.atMs + 1_000,
      id: `t${String(index)}`,
      body: new TextEncoder().encode(JSON.stringify(documentOf(item))),
    });
  }
  return new ArchiveTraceStore({ store, environment: ENV, now: () => nowMs });
}

// regression: trace-search-hides-errors-without-count-metadata
test('last errors reads the failure and its counts from the archived trace', async () => {
  const traceId = '11111111111111111111111111111111';
  const nowMs = 1_700_000_010_000;
  const store = await archiveWith(
    [
      {
        id: traceId,
        atMs: 1_700_000_000_000,
        error: true,
        name: 'room.schedule',
        message: 'literal room failure',
        events: [
          {
            name: 'exception',
            timeUnixNano: nanos(1_700_000_000_000),
            attributes: [
              {
                key: 'exception.message',
                value: { stringValue: 'literal room failure' },
              },
              {
                key: 'exception.stacktrace',
                value: { stringValue: 'room-handler.ts:42' },
              },
            ],
          },
        ],
      },
    ],
    nowMs
  );
  const result = await runCommand(
    { store, nowMs },
    parseArgs(['last', '--errors'])
  );
  expect(result.code).toBe(0);
  expect(result.text).toContain('ERROR(1)');
  expect(result.text).toContain('1 spans');
  expect(result.text).toContain('literal room failure');
  expect(result.text).toContain('room-handler.ts:42');
});

const BUSY_NOW_MS = Date.parse('2026-10-21T09:00:00.000Z');
const ERROR_TRACE = '00000000000000000000000000000999';

function traceName(index: number): string {
  return index.toString(16).padStart(32, '0');
}

function busyArchive(): Promise<ArchiveTraceStore> {
  const quiet = Array.from({ length: 130 }, (_, index) => ({
    id: traceName(index + 1),
    atMs: BUSY_NOW_MS - 3_500_000 + index * 20_000,
    error: false,
  }));
  return archiveWith(
    [...quiet, { id: ERROR_TRACE, atMs: BUSY_NOW_MS - 1_800_000, error: true }],
    BUSY_NOW_MS
  );
}

describe('a busy hour in the archive', () => {
  // regression: obs-last-omits-newest-error-trace
  test('last shows the error trace that last --errors shows, first', async () => {
    const plain = await runCommand(
      { store: await busyArchive(), nowMs: BUSY_NOW_MS },
      parseArgs(['last', '--window', '1h'])
    );
    const errorsOnly = await runCommand(
      { store: await busyArchive(), nowMs: BUSY_NOW_MS },
      parseArgs(['last', '--window', '1h', '--errors'])
    );
    expect(errorsOnly.text).toContain(ERROR_TRACE);
    expect(plain.text).toContain(ERROR_TRACE);
    expect(plain.text.indexOf(ERROR_TRACE)).toBeLessThan(
      plain.text.indexOf(traceName(130))
    );
    expect(plain.text).toContain('drain failed');
  });

  // regression: obs-errors-empty-on-busy-window
  test('errors lists the error trace instead of reporting that none matched', async () => {
    const result = await runCommand(
      { store: await busyArchive(), nowMs: BUSY_NOW_MS },
      parseArgs(['errors', '--since', '1h'])
    );
    expect(result.code).toBe(0);
    expect(result.text).toContain(ERROR_TRACE);
    expect(result.text).not.toContain('No traces matched');
  });

  test('a limit that cut the list is announced and --all raises it', async () => {
    const cut = await runCommand(
      { store: await busyArchive(), nowMs: BUSY_NOW_MS },
      parseArgs(['last', '--window', '1h'])
    );
    expect(cut.text).toContain(
      'WARNING truncated: recent: stopped after 50 traces'
    );
    expect(cut.text).toContain('--all');
    const all = await runCommand(
      { store: await busyArchive(), nowMs: BUSY_NOW_MS },
      parseArgs(['last', '--window', '1h', '--all'])
    );
    expect(all.text).not.toContain('WARNING truncated');
    expect(
      all.text.split('\n').filter((line) => line.includes('worker.fetch'))
    ).toHaveLength(130);
  });

  test('a window with no errors says so without suggesting an id lookup', async () => {
    const result = await runCommand(
      { store: await busyArchive(), nowMs: BUSY_NOW_MS },
      parseArgs(['errors', '--since', '10m'])
    );
    expect(result.code).toBe(1);
    expect(result.text).toContain('No error traces in this range.');
    expect(result.text).not.toContain('bun obs find');
  });
});

test('a window bigger than the read budget is announced as a cut, not hidden', async () => {
  const store = new ObjectStoreImplInMemory();
  for (const index of [0, 1, 2]) {
    await writeTelemetryDocument(store, {
      environment: ENV,
      signal: 'traces',
      atMs: BUSY_NOW_MS - 600_000 + index * 60_000,
      id: `b${String(index)}`,
      body: new TextEncoder().encode(
        JSON.stringify(
          documentOf({
            id: traceName(index + 1),
            atMs: BUSY_NOW_MS - 601_000 + index * 60_000,
            error: false,
          })
        )
      ),
    });
  }
  const traces = new ArchiveTraceStore({
    store,
    environment: ENV,
    now: () => BUSY_NOW_MS,
    maxObjects: 2,
  });
  const result = await runCommand(
    { store: traces, nowMs: BUSY_NOW_MS },
    parseArgs(['last', '--window', '1h'])
  );
  expect(result.text).toContain(
    'the window held more export files than one search reads'
  );
});
