import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { SERVER_SERVICE_NAME } from '@libs/observability-shared-ts/service-names';
import { spawnOwned } from '@pkgs/dev-owner-server-ts/dev-owner-spawn';

async function runWorker(...args: string[]) {
  const child = spawnOwned(
    process.execPath,
    [
      '--no-env-file',
      join(import.meta.dir, 'worker-cron-bootstrap.fixture.ts'),
      ...args,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (chunk) => {
    stdout += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
  });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  expect(code, stderr).toBe(0);
  const messages: unknown[] = stderr
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line): unknown => JSON.parse(line));
  const lastLine = stdout.trim().split('\n').at(-1) ?? '';
  const result: unknown = JSON.parse(lastLine);
  return { messages, result };
}

function hasMessage(
  messages: readonly unknown[],
  level: string,
  msg: string
): boolean {
  return messages.some(
    (entry) =>
      typeof entry === 'object' &&
      entry !== null &&
      Reflect.get(entry, 'level') === level &&
      Reflect.get(entry, 'msg') === msg
  );
}

test('incomplete purchase credentials disable checkout without blocking the worker', async () => {
  const { messages, result } = await runWorker('--partial-billing');
  expect(
    hasMessage(
      messages,
      'error',
      'Invalid billing configuration. Purchases are disabled.'
    )
  ).toBe(true);
  expect(result).toMatchObject({ composed: 1, queried: true });
}, 60_000);

// regression: worker-cron-cold-outbox-registry
test('deployed cron exports bounded metrics and releases each database session', async () => {
  const { messages, result } = await runWorker();
  expect(
    hasMessage(
      messages,
      'warn',
      'no billing provider configured; billing routes will return 503'
    )
  ).toBe(true);
  expect(result).toMatchObject({
    composed: 1,
    queried: true,
    closed: 2,
    fetchMetricExports: 0,
  });
  const metrics = arrayField(result, 'metrics');
  expect(metrics).toHaveLength(2);
  expectScheduledMetrics(metrics);
}, 60_000);

// regression: cron-round-runs-far-from-its-database
test('a deployed cron runs its round inside a placed fetch of the same Worker', async () => {
  const { result } = await runWorker('--self-binding');
  expect(result).toMatchObject({
    composed: 1,
    queried: true,
    closed: 2,
    handoffs: 2,
    openedOutsideHandoff: 0,
    openedByPublicRequest: 0,
    fetchMetricExports: 0,
  });
  expectScheduledMetrics(arrayField(result, 'metrics'));
}, 60_000);

test('cron ticks do not wake the live-update hub', async () => {
  const { result } = await runWorker('--hub', '--self-binding');
  expect(result).toMatchObject({ hubPublishes: 0 });
}, 60_000);

// regression: sign-in-request-waits-for-the-whole-app-to-boot
test('a preflight answers without booting the app', async () => {
  const { result } = await runWorker('--preflight');
  expect(result).toEqual({
    status: 204,
    composedWhenAnswered: 0,
    composed: 0,
    opened: 0,
  });
}, 60_000);

function arrayField(value: unknown, key: string): readonly unknown[] {
  if (typeof value !== 'object' || value === null || !(key in value))
    throw new Error(`Missing ${key} in worker metrics`);
  const field: unknown = Reflect.get(value, key);
  if (!Array.isArray(field)) throw new Error(`Expected an array at ${key}`);
  return field;
}

function expectScheduledMetrics(payloads: readonly unknown[]) {
  const attribute = (key: string, stringValue: string) => ({
    key,
    value: { stringValue },
  });
  for (const [index, payload] of payloads.entries()) {
    const [entry] = arrayField(payload, 'resourceMetrics');
    expect(entry).toMatchObject({
      resource: {
        attributes: [
          attribute('service.name', SERVER_SERVICE_NAME),
          attribute('service.instance.id', 'scheduled'),
          attribute('deployment.environment.name', 'prd'),
        ],
      },
    });
    const [scope] = arrayField(entry, 'scopeMetrics');
    const metrics = arrayField(scope, 'metrics');
    expect(metrics).toHaveLength(2);
    for (const { name, dimensions } of [
      {
        name: 'outbox.drain.runs',
        dimensions: [attribute('app.outcome', 'success')],
      },
      { name: 'telemetry.pipeline.heartbeat', dimensions: [] },
    ]) {
      const match = metrics.find(
        (entry) =>
          typeof entry === 'object' &&
          entry !== null &&
          Reflect.get(entry, 'name') === name
      );
      expect(match).toBeDefined();
      const sum: unknown =
        typeof match === 'object' && match !== null
          ? Reflect.get(match, 'sum')
          : undefined;
      expect(sum).toMatchObject({
        aggregationTemporality: 2,
        isMonotonic: true,
        dataPoints: [
          {
            asDouble: index + 1,
            attributes: [
              attribute('deployment.environment.name', 'prd'),
              ...dimensions,
            ],
          },
        ],
      });
    }
  }
}
