import type { Clock } from '@platform/clock-shared/types';
import type { BugReportStorage } from './storage';

const MAX_INCIDENTS = 3;
const MAX_SCREENS = 8;
const MAX_STARTUP_STAGES = 8;
const MAX_CAUSES = 3;
const MAX_CAUSE_POSITIONS = 4;
const STARTUP_FAILURE =
  /^App startup failed\. Reference: (?:[a-f0-9]{7}|unknown)-[a-f0-9]{8}$/;
const SCRIPT_POSITION = /\/([\w.-]{1,120}\.m?js:\d+:\d+)\)?$/;
const ERROR_NAME = /^[A-Z][A-Za-z]{2,39}(?:Error|Exception)$/;
const STARTUP_STAGE = /^[a-z]{1,20}(?:\.[a-z]{1,20}){1,3}$/;
const SCREEN_NAME = /^[a-z]{1,30}(?:-[a-z]{1,30}){0,8}$/;
const SQLITE_OVERLAP =
  'native SQLite transactions must not overlap on one connection';

export type CrashOrigin = {
  readonly where:
    | 'An uncaught error'
    | 'An unhandled rejection'
    | 'A failure the app caught';
  readonly script?: string | undefined;
};

function locations(text: string | undefined): string[] {
  const frames: string[] = [];
  for (const line of (text ?? '').slice(0, 12000).split('\n')) {
    const frame = SCRIPT_POSITION.exec(line)?.[1];
    if (frame) frames.push(frame);
    if (frames.length === 12) break;
  }
  return frames;
}

function failureWithoutItsWords(
  reason: unknown,
  { where }: CrashOrigin
): string {
  if (reason === undefined || reason === null)
    return `${where} with no details`;
  if (reason instanceof Error) return `${where} with no script position`;
  if (typeof reason === 'string') return `${where} with only a message`;
  const kind = Object.prototype.toString.call(reason).slice(8, -1);
  return `${where} with ${/^[A-Z][A-Za-z]{1,39}$/.test(kind) ? kind : 'something'} instead of an error`;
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
  return error && ERROR_NAME.test(error.name)
    ? error.name
    : 'Application failure';
}

function causesOf(error: Error | undefined): readonly string[] {
  const lines: string[] = [];
  let { cause } = error ?? {};
  for (let depth = 0; depth < MAX_CAUSES; depth += 1) {
    if (!(cause instanceof Error)) break;
    lines.push(
      `Caused by ${classification(cause)}`,
      ...locations(cause.stack).slice(0, MAX_CAUSE_POSITIONS)
    );
    ({ cause } = cause);
  }
  return lines;
}

function screenNames(mounted: () => readonly string[]): readonly string[] {
  return mounted()
    .filter((name) => SCREEN_NAME.test(name))
    .slice(0, MAX_SCREENS);
}

function unfinishedStartup(pending: () => unknown): readonly string[] {
  const stages = pending();
  if (!Array.isArray(stages)) return [];
  const known = stages
    .filter(
      (stage): stage is string =>
        typeof stage === 'string' && STARTUP_STAGE.test(stage)
    )
    .slice(0, MAX_STARTUP_STAGES);
  return known.length === 0
    ? []
    : [`Startup was still waiting for ${known.join(', ')}`];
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
  readonly screens: () => readonly string[];
  /** What startup has begun and not finished, while the app opens. */
  readonly startupPending: () => unknown;
  readonly flush: () => Promise<void>;
};

async function queueIncident(
  options: CrashOptions,
  incident: {
    readonly signature: string;
    readonly createdAt: string;
    readonly evidence: readonly string[];
    readonly screens: readonly string[];
  }
): Promise<void> {
  const { signature, createdAt, evidence, screens } = incident;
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
          {
            name: 'app',
            status: 'available',
            value: { version: build, screens },
          },
          { name: 'device', status: 'available', value: { platform } },
        ],
      },
    },
    files: { pictures: [], attachments: [] },
  });
  void options.flush();
}

function readIncident(reason: unknown, origin: CrashOrigin) {
  if (typeof reason === 'string' && STARTUP_FAILURE.test(reason))
    return {
      title: 'App startup failed',
      evidence: [reason],
      cause: undefined,
    };
  const error = reason instanceof Error ? reason : undefined;
  const title = classification(error);
  const stack = locations(error?.stack);
  if (stack.length > 0)
    return {
      title,
      evidence: [title, origin.where, ...stack],
      cause: error?.name === 'AssertCrashError' ? error.message : stack,
    };
  const nameless = [
    failureWithoutItsWords(reason, origin),
    ...locations(origin.script),
  ];
  return {
    title,
    evidence: [title, ...nameless],
    cause: error?.message ?? nameless,
  };
}

export function createCrashReporter(
  options: CrashOptions
): (reason: unknown, origin: CrashOrigin) => Promise<void> {
  const seen = new Set<string>();
  let pending = Promise.resolve();
  return (reason, origin) => {
    if (seen.size >= MAX_INCIDENTS) return pending;
    const { title, evidence: own, cause } = readIncident(reason, origin);
    const causes = causesOf(reason instanceof Error ? reason : undefined);
    const evidence = [
      ...own,
      ...causes,
      ...unfinishedStartup(options.startupPending),
    ];
    const signature = JSON.stringify([
      options.build,
      options.platform,
      title,
      origin.where,
      cause,
      ...causes,
    ]);
    if (seen.has(signature)) return pending;
    seen.add(signature);
    const createdAt = new Date(options.clock.now()).toISOString();
    const screens = screenNames(options.screens);
    pending = pending
      .then(async () => {
        await queueIncident(options, {
          signature,
          createdAt,
          evidence,
          screens,
        });
      })
      .catch(() => {
        seen.delete(signature);
      });
    return pending;
  };
}
