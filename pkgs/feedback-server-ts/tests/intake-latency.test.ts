import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import {
  BUG_REPORT_PATH,
  createBugReportHttpApp,
} from '@pkgs/feedback-server-ts/bug-report-http-app';
import { objectStoreBugReportStore } from '@pkgs/feedback-server-ts/object-store-bug-reports';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';

const ORIGIN = 'https://app.example';
const ALICE = '22222222-2222-4222-8222-222222222222';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function reportId(index: number): string {
  return `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`;
}

function sendReport(
  app: ReturnType<typeof createBugReportHttpApp>,
  clock: Clock,
  options: { readonly pictures?: readonly Blob[] } = {}
): Promise<Response> {
  const form = new FormData();
  form.set(
    'report',
    JSON.stringify({
      schema: 'bug-report/v1',
      id: reportId(1),
      reporterId: ALICE,
      description: 'Bug number 1',
      createdAt: new Date(clock.now()).toISOString(),
      debugInfo: { events: [], details: [] },
    })
  );
  for (const picture of options.pictures ?? [])
    form.append('screenshot', picture, 'screenshot');
  return app(
    new Request(`${ORIGIN}${BUG_REPORT_PATH}`, {
      method: 'POST',
      body: form,
      headers: { Origin: ORIGIN },
    })
  );
}

test('a bug report starts checking receipt while the sender daily limit is still resolving', async () => {
  const { clock } = createHarnessClock({
    startMs: Date.parse('2026-03-02T10:00:00.000Z'),
  });
  const { records, attachments } = objectStoreBugReportStore(
    new ObjectStoreImplInMemory(),
    clock
  );
  const findStarted = Promise.withResolvers<undefined>();
  const resolveLimit = Promise.withResolvers<null>();
  let findStartedBeforeLimitSettled = false;
  let limitSettled = false;
  const app = createBugReportHttpApp({
    store: {
      records: {
        ...records,
        find(id) {
          return new Promise((resolvePromise) => {
            findStartedBeforeLimitSettled = !limitSettled;
            findStarted.resolve(undefined);
            resolvePromise(records.find(id));
          });
        },
      },
      attachments,
    },
    clock,
    allowedOrigins: [ORIGIN],
    dailyLimitFor: async () => {
      const limit = await resolveLimit.promise;
      limitSettled = true;
      return limit;
    },
  });
  const pending = sendReport(app, clock);
  await findStarted.promise;
  resolveLimit.resolve(null);
  expect((await pending).status).toBe(201);
  expect(findStartedBeforeLimitSettled).toBe(true);
});

test('report.json is uploaded in parallel with screenshots and all finish before recording the issue', async () => {
  const { clock } = createHarnessClock({
    startMs: Date.parse('2026-03-02T10:00:00.000Z'),
  });
  const { records, attachments } = objectStoreBugReportStore(
    new ObjectStoreImplInMemory(),
    clock
  );
  const screenshotGate = Promise.withResolvers<undefined>();
  const reportJsonStarted = Promise.withResolvers<undefined>();
  let screenshotFinished = false;
  let reportJsonStartedWhileScreenshotPending = false;
  let recordedBeforeUploadsFinished = false;
  const app = createBugReportHttpApp({
    store: {
      records: {
        ...records,
        record(report) {
          if (!screenshotFinished) recordedBeforeUploadsFinished = true;
          return records.record(report);
        },
      },
      attachments: {
        ...attachments,
        async put(id, name, bytes, contentType) {
          if (name === 'screenshots/1') {
            await screenshotGate.promise;
            await attachments.put(id, name, bytes, contentType);
            screenshotFinished = true;
            return;
          }
          if (name === 'report.json') {
            reportJsonStartedWhileScreenshotPending = !screenshotFinished;
            reportJsonStarted.resolve(undefined);
          }
          await attachments.put(id, name, bytes, contentType);
        },
      },
    },
    clock,
    allowedOrigins: [ORIGIN],
  });
  const pending = sendReport(app, clock, {
    pictures: [new Blob([PNG], { type: 'image/png' })],
  });
  await reportJsonStarted.promise;
  screenshotGate.resolve(undefined);
  expect((await pending).status).toBe(201);
  expect(reportJsonStartedWhileScreenshotPending).toBe(true);
  expect(recordedBeforeUploadsFinished).toBe(false);
});

test('intake answers immediately without waiting for dailyLimitFor when device count is below the guest limit', async () => {
  const { clock } = createHarnessClock({
    startMs: Date.parse('2026-03-02T10:00:00.000Z'),
  });
  const { records, attachments } = objectStoreBugReportStore(
    new ObjectStoreImplInMemory(),
    clock
  );
  const stalledLimit = Promise.withResolvers<number | null>();
  const app = createBugReportHttpApp({
    store: { records, attachments },
    clock,
    allowedOrigins: [ORIGIN],
    dailyLimitFor: () => stalledLimit.promise,
  });

  expect((await sendReport(app, clock)).status).toBe(201);
  stalledLimit.resolve(null);
});

test('intake waits for dailyLimitFor once device count reaches the guest limit', async () => {
  const { clock } = createHarnessClock({
    startMs: Date.parse('2026-03-02T10:00:00.000Z'),
  });
  const { records, attachments } = objectStoreBugReportStore(
    new ObjectStoreImplInMemory(),
    clock
  );
  const limitGate = Promise.withResolvers<number | null>();
  let waitCount = 0;
  const app = createBugReportHttpApp({
    store: {
      records: {
        ...records,
        countOnDay: () => Promise.resolve({ fromDevice: 20, total: 20 }),
      },
      attachments,
    },
    clock,
    allowedOrigins: [ORIGIN],
    dailyLimitFor: () =>
      new Promise((resolve) => {
        waitCount++;
        resolve(limitGate.promise);
      }),
  });

  let finished = false;
  const pending = sendReport(app, clock).then((res) => {
    finished = true;
    return res;
  });
  for (let tick = 0; tick < 10; tick++) await Promise.resolve();
  expect(waitCount).toBe(1);
  expect(finished).toBe(false);
  limitGate.resolve(100);
  expect((await pending).status).toBe(201);
});
