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
  screens: readonly string[] = []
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
