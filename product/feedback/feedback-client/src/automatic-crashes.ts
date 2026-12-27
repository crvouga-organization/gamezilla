import type { Clock } from '@platform/clock-shared/types';
import type { BugReportStorage } from './storage';

const MAX_INCIDENTS = 3;
const SQLITE_OVERLAP =
  'native SQLite transactions must not overlap on one connection';

function locations(error: Error | undefined): string[] {
  const frames: string[] = [];
  for (const line of (error?.stack ?? '').slice(0, 12000).split('\n')) {
    const frame = /\/([\w.-]{1,120}\.m?js:\d+:\d+)\)?$/.exec(line)?.[1];
    if (frame) frames.push(frame);
    if (frames.length === 12) break;
  }
  return frames;
}

function classification(error: Error | undefined): string {
  if (error?.name === 'AssertCrashError')
    return error.message === SQLITE_OVERLAP
      ? SQLITE_OVERLAP
      : 'Assertion failed';
  if (error instanceof TypeError) return 'TypeError';
  if (error instanceof RangeError) return 'RangeError';
  if (error instanceof ReferenceError) return 'ReferenceError';
  if (error instanceof SyntaxError) return 'SyntaxError';
  return 'Application failure';
}

async function incidentId(signature: string): Promise<string> {
  const bytes = new TextEncoder().encode(signature);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest, 0, 16), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

type CrashOptions = {
  readonly storage: BugReportStorage;
  readonly clock: Clock;
  readonly build: string;
  readonly platform: string;
  readonly flush: () => Promise<void>;
};

async function queueIncident(
  options: CrashOptions,
  incident: {
    readonly signature: string;
    readonly createdAt: string;
    readonly evidence: readonly string[];
  }
): Promise<void> {
  const { signature, createdAt, evidence } = incident;
  const id = await incidentId(signature);
  const { storage, build, platform } = options;
  if ((await storage.waitingIds()).some((key) => key.endsWith(id))) return;
  await storage.keep({
    submission: {
      schema: 'bug-report/v1',
      id,
      reporterId: await storage.reporterId(),
      category: 'bug',
      createdAt,
      description: 'Automatic crash: ' + evidence.join('\n'),
      debugInfo: {
        events: [
          {
            kind: 'trouble',
            at: createdAt,
            text: evidence.join('\n'),
          },
        ],
        details: [
          { name: 'app', status: 'available', value: { version: build } },
          { name: 'device', status: 'available', value: { platform } },
        ],
      },
    },
    files: { pictures: [], attachments: [] },
  });
  void options.flush();
}

export function createCrashReporter(
  options: CrashOptions
): (reason: unknown) => Promise<void> {
  const seen = new Set<string>();
  let pending = Promise.resolve();
  return (reason) => {
    if (seen.size >= MAX_INCIDENTS) return pending;
    const error = reason instanceof Error ? reason : undefined;
    const startup =
      typeof reason === 'string' &&
      /^App startup failed\. Reference: (?:[a-f0-9]{7}|unknown)-[a-f0-9]{8}$/.test(
        reason
      );
    const title = startup ? 'App startup failed' : classification(error);
    const frames = locations(error);
    const evidence = startup ? [reason] : [title, ...frames];
    const signature = JSON.stringify([
      options.build,
      options.platform,
      title,
      error?.name === 'AssertCrashError' || frames.length === 0
        ? error?.message
        : frames,
    ]);
    if (seen.has(signature)) return pending;
    seen.add(signature);
    const createdAt = new Date(options.clock.now()).toISOString();
    pending = pending
      .then(async () => {
        await queueIncident(options, { signature, createdAt, evidence });
      })
      .catch(() => {
        seen.delete(signature);
      });
    return pending;
  };
}
