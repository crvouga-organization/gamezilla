import { expect, test } from 'bun:test';
import { readBugReportSubmission } from '@product/feedback-shared/bug-report';
import {
  type CrashOrigin,
  createCrashReporter,
} from '../src/automatic-crashes';
import { BugReportStorage } from '../src/storage';
import { createDevice } from './support';

test('an offline crash survives reopening, keeps its issue id and leaves the draft private', async () => {
  const device = createDevice();
  await device.controller.open();
  device.controller.describe('private draft');
  await device.controller.settled();
  const storage = new BugReportStorage(
    device.store,
    () => '10000000-0000-0000-0000-000000000001'
  );
  const options = {
    storage,
    clock: device.clock,
    build: 'abcdef1',
    platform: 'ios-capacitor',
    screens: () => ['game-session-stage'],
    startupPending: () => [],
  };
  const caught = { where: 'A failure the app caught' } as const;
  const error = new TypeError('private text');
  error.stack = 'private text\nread@capacitor://localhost/assets/game.js:12:34';
  const offline = createCrashReporter({
    ...options,
    flush: async () => undefined,
  });
  await offline(error, caught);
  await offline(error, caught);
  expect(await storage.waitingIds()).toHaveLength(1);
  device.controller.dispose();
  const reopened = createDevice(device.store);
  await reopened.controller.ready;
  await reopened.controller.settled();
  expect(reopened.sent).toHaveLength(1);
  const first = readBugReportSubmission(reopened.sent[0]?.submission);
  expect(first.description).toContain('TypeError');
  expect(JSON.stringify(first)).not.toContain('private');
  expect(reopened.sent[0]?.files).toEqual({ pictures: [], attachments: [] });
  expect(reopened.controller.state().description).toBe('private draft');
  const online = createCrashReporter({
    ...options,
    flush: reopened.controller.flush,
  });
  await online(error, caught);
  await reopened.controller.settled();
  expect(reopened.sent[1]?.submission.id).toBe(first.id);
  reopened.controller.dispose();
});

async function reportOf(
  reason: unknown,
  origin: CrashOrigin,
  screens: readonly string[] = [],
  startupPending: unknown = undefined
) {
  const device = createDevice();
  const reporter = createCrashReporter({
    storage: new BugReportStorage(
      device.store,
      () => '10000000-0000-0000-0000-000000000001'
    ),
    clock: device.clock,
    build: 'abcdef1',
    platform: 'web',
    screens: () => screens,
    startupPending: () => startupPending,
    flush: device.controller.flush,
  });
  await reporter(reason, origin);
  await device.controller.settled();
  device.controller.dispose();
  expect(device.sent).toHaveLength(1);
  return readBugReportSubmission(device.sent[0]?.submission);
}

function withoutStack(error: Error): Error {
  error.stack = 'private text';
  return error;
}

// regression: nameless-crash-report-says-nothing
test('a crash without a stack says how it surfaced, what was thrown and where, but never what it said', async () => {
  const uncaught = {
    where: 'An uncaught error',
    script: 'https://private.example/assets/game-3abc.js:12:34',
  } as const;
  const rejected = { where: 'An unhandled rejection' } as const;
  const reports = [
    await reportOf('private text', uncaught),
    await reportOf(undefined, rejected),
    await reportOf({ secret: 'private text' }, rejected),
    await reportOf(new Response('private text'), rejected),
    await reportOf(withoutStack(new Error('private text')), {
      where: 'A failure the app caught',
    }),
    await reportOf(
      withoutStack(new DOMException('private text', 'QuotaExceededError')),
      rejected
    ),
  ];
  expect(reports.map(({ description }) => description.split('\n'))).toEqual([
    [
      'Automatic crash: Application failure',
      'An uncaught error with only a message',
      'game-3abc.js:12:34',
    ],
    [
      'Automatic crash: Application failure',
      'An unhandled rejection with no details',
    ],
    [
      'Automatic crash: Application failure',
      'An unhandled rejection with Object instead of an error',
    ],
    [
      'Automatic crash: Application failure',
      'An unhandled rejection with Response instead of an error',
    ],
    [
      'Automatic crash: Application failure',
      'A failure the app caught with no script position',
    ],
    [
      'Automatic crash: QuotaExceededError',
      'An unhandled rejection with no script position',
    ],
  ]);
  expect(JSON.stringify(reports)).not.toContain('private');
  expect(new Set(reports.map(({ id }) => id)).size).toBe(reports.length);
});

test('a crash names the screens by the names the code gives them and nothing that could name a person or a game', async () => {
  const report = await reportOf(
    new TypeError('private text'),
    { where: 'A failure the app caught' },
    ['space-unreachable', 'game-7f3a9c', 'Alice', 'puzzle-stage', '']
  );
  expect(report.debugInfo.details).toContainEqual({
    name: 'app',
    status: 'available',
    value: {
      version: 'abcdef1',
      screens: ['space-unreachable', 'puzzle-stage'],
    },
  });
});

function wrapped(cause: unknown): Error {
  const error = new Error('private text', { cause });
  error.stack = 'private text\nrun@https://private.example/assets/app.js:1:2';
  return error;
}

function timedOut(): Error {
  const error = new Error('private text');
  error.name = 'RpcTimeoutError';
  error.stack =
    'private text\nask@https://private.example/assets/database.js:3:4';
  return error;
}

// regression: crash-report-left-out-the-cause
test('a crash that wraps another failure also names that failure, never its words', async () => {
  const rejected = { where: 'An unhandled rejection' } as const;
  const loop = wrapped(undefined);
  loop.cause = loop;
  const plain = await reportOf(wrapped(undefined), rejected);
  const timeout = await reportOf(wrapped(wrapped(timedOut())), rejected);
  const type = await reportOf(wrapped(new TypeError('private text')), rejected);
  const words = await reportOf(wrapped('private text'), rejected);
  const endless = await reportOf(loop, rejected);
  expect(plain.description.split('\n')).toEqual([
    'Automatic crash: Application failure',
    'An unhandled rejection',
    'app.js:1:2',
  ]);
  expect(timeout.description.split('\n')).toEqual([
    'Automatic crash: Application failure',
    'An unhandled rejection',
    'app.js:1:2',
    'Caused by Application failure',
    'app.js:1:2',
    'Caused by RpcTimeoutError',
    'database.js:3:4',
  ]);
  expect(type.description).toContain('\nCaused by TypeError');
  expect(words.description).toBe(plain.description);
  expect(endless.description.match(/Caused by/g)).toHaveLength(3);
  const reports = [plain, timeout, type, endless];
  expect(new Set(reports.map(({ id }) => id)).size).toBe(reports.length);
  expect(JSON.stringify(reports)).not.toContain('private');
});

// regression: stuck-boot-crash-says-nothing
test('a crash with a stack still says how it surfaced, so a named stuck-boot error is not just Application failure', async () => {
  const stuck = new Error('private text');
  stuck.name = 'BootStuckError';
  stuck.stack =
    'private text\nstuck@https://private.example/assets/opening-solid.js:3:86033';
  const caught = await reportOf(stuck, {
    where: 'A failure the app caught',
  });
  expect(caught.description.split('\n')).toEqual([
    'Automatic crash: BootStuckError',
    'A failure the app caught',
    'opening-solid.js:3:86033',
  ]);
  const plain = new Error('private text');
  plain.stack = 'private text\nrun@https://private.example/assets/app.js:1:2';
  const uncaught = await reportOf(plain, { where: 'An uncaught error' });
  expect(uncaught.description.split('\n')).toEqual([
    'Automatic crash: Application failure',
    'An uncaught error',
    'app.js:1:2',
  ]);
  expect(JSON.stringify([caught, uncaught])).not.toContain('private');
});

// regression: stuck-boot-crash-hides-what-it-waited-for
test('a crash while the app opens says which startup step it was still waiting for, and nothing else the device offers', async () => {
  const stuck = new Error('private text');
  stuck.name = 'BootStuckError';
  stuck.stack = 'private text\nstuck@https://private.example/assets/app.js:1:2';
  const caught = { where: 'A failure the app caught' } as const;
  const waiting = await reportOf(
    stuck,
    caught,
    [],
    [
      'client.boot.pool',
      'db.connect',
      'private text',
      { secret: 'private text' },
    ]
  );
  expect(waiting.description.split('\n')).toEqual([
    'Automatic crash: BootStuckError',
    'A failure the app caught',
    'app.js:1:2',
    'Startup was still waiting for client.boot.pool, db.connect',
  ]);
  const opened = await reportOf(stuck, caught, [], []);
  expect(opened.description).not.toContain('Startup was');
  expect(opened.id).toBe(waiting.id);
  expect(JSON.stringify([waiting, opened])).not.toContain('private');
});
