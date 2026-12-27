import { expect, test } from 'bun:test';
import { readBugReportSubmission } from '@product/feedback-shared/bug-report';
import { createCrashReporter } from '../src/automatic-crashes';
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
  };
  const error = new TypeError('private text');
  error.stack = 'private text\nread@capacitor://localhost/assets/game.js:12:34';
  const offline = createCrashReporter({
    ...options,
    flush: async () => undefined,
  });
  await offline(error);
  await offline(error);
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
  await online(error);
  await reopened.controller.settled();
  expect(reopened.sent[1]?.submission.id).toBe(first.id);
  reopened.controller.dispose();
});
