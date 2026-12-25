import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { spawnOwned } from '@platform/dev-owner-server/dev-owner-spawn';
import { SERVER_SERVICE_NAME } from '@product/infra-observability-shared/service-names';

async function runFixture(mode: string): Promise<unknown> {
  const child = spawnOwned(
    process.execPath,
    [
      '--no-env-file',
      join(import.meta.dir, 'cold-readiness-fast-path.fixture.ts'),
      mode,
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
  const lastLine = stdout.trim().split('\n').at(-1) ?? '';
  return JSON.parse(lastLine);
}

function arrayField(value: unknown, key: string): readonly unknown[] {
  if (typeof value !== 'object' || value === null || !(key in value)) return [];
  const field: unknown = Reflect.get(value, key);
  return Array.isArray(field) ? field : [];
}

function stringField(value: unknown, key: string): string | undefined {
  if (typeof value !== 'object' || value === null || !(key in value))
    return undefined;
  const field: unknown = Reflect.get(value, key);
  return typeof field === 'string' ? field : undefined;
}

function resourceServiceName(resourceSpan: unknown): string | undefined {
  if (typeof resourceSpan !== 'object' || resourceSpan === null)
    return undefined;
  const resource: unknown = Reflect.get(resourceSpan, 'resource');
  for (const attr of arrayField(resource, 'attributes')) {
    if (stringField(attr, 'key') !== 'service.name') continue;
    if (typeof attr === 'object' && attr !== null) {
      return stringField(Reflect.get(attr, 'value'), 'stringValue');
    }
  }
  return undefined;
}

type ExtractedSpan = {
  readonly service: string | undefined;
  readonly traceId: string | undefined;
  readonly name: string | undefined;
};

function collectScopeSpans(
  service: string | undefined,
  scopeSpan: unknown,
  spans: ExtractedSpan[]
): void {
  for (const span of arrayField(scopeSpan, 'spans')) {
    spans.push({
      service,
      traceId: stringField(span, 'traceId'),
      name: stringField(span, 'name'),
    });
  }
}

function extractExportedSpans(result: unknown): readonly ExtractedSpan[] {
  const spans: ExtractedSpan[] = [];
  for (const batch of arrayField(result, 'exportedTraces')) {
    for (const rs of arrayField(batch, 'resourceSpans')) {
      const service = resourceServiceName(rs);
      for (const ss of arrayField(rs, 'scopeSpans')) {
        collectScopeSpans(service, ss, spans);
      }
    }
  }
  return spans;
}

// regression: cold-readiness-probe-boots-whole-app
test('cold health, readiness, and pubsub probes answer without loading product-server, room runtime, or telemetry', async () => {
  const result = await runFixture('cold-untraced');
  expect(result).toMatchObject({
    counts: {
      productServerLoaded: 0,
      openRequestDbLoaded: 0,
      roomBootLoaded: 0,
      metricsAggregatorLoaded: 0,
      telemetryLoaded: 0,
      dbOpens: 1,
      hubPublishes: 2,
    },
    healthStatus: 200,
    healthBody: { status: 'ok' },
    pubsubStatus: 204,
    readyStatus: 200,
    readyContentType: 'application/health+json',
    readyCacheControl: 'no-store',
    readyBody: {
      status: 'pass',
      checks: {
        'postgres:responseTime': [
          expect.objectContaining({
            status: 'pass',
            componentType: 'datastore',
          }),
        ],
        'pubsub:responseTime': [
          expect.objectContaining({
            status: 'pass',
            componentType: 'component',
          }),
        ],
      },
    },
    disconnectsBeforeWaitUntil: 0,
    disconnectsAfterWaitUntil: 1,
    missingSecretsStatus: 503,
    missingSecretsBody: { error: 'api misconfigured' },
    missingDbUrlStatus: 503,
    missingDbUrlBody: { error: 'api misconfigured' },
    missingHubStatus: 503,
  });
}, 60_000);

test('untraced production liveness probes answer directly without loading root-health-boot', async () => {
  const result = await runFixture('health-only');
  expect(result).toMatchObject({
    counts: {
      productServerLoaded: 0,
      rootHealthBootLoaded: 0,
      openRequestDbLoaded: 0,
      dbOpens: 0,
      hubPublishes: 0,
    },
    healthStatus: 200,
    healthBody: { status: 'ok' },
    headStatus: 200,
  });
}, 60_000);

test('cold readiness opens Postgres and checks PubSub in parallel', async () => {
  const result = await runFixture('parallel-check');
  expect(result).toMatchObject({
    counts: {
      productServerLoaded: 0,
      openRequestDbLoaded: 0,
      parallelOverlap: true,
      dbOpens: 1,
      hubPublishes: 1,
    },
    readyStatus: 200,
    readyBody: { status: 'pass' },
  });
}, 60_000);

test('cold readiness reports a 503 health body when Postgres cannot open', async () => {
  const result = await runFixture('db-open-fails');
  expect(JSON.stringify(result)).not.toContain('connection refused');
  expect(result).toMatchObject({
    counts: {
      productServerLoaded: 0,
      dbOpens: 2,
      hubPublishes: 1,
    },
    readyStatus: 503,
    readyBody: {
      status: 'fail',
      checks: {
        'postgres:responseTime': [
          expect.objectContaining({
            status: 'fail',
            output: 'postgres connection failed',
          }),
        ],
        'pubsub:responseTime': [expect.objectContaining({ status: 'pass' })],
      },
    },
  });
}, 60_000);

test('traced health and readiness probes archive worker.fetch and db.open spans under telemetry/prd/traces without booting product-server', async () => {
  const result = await runFixture('traced');
  expect(result).toMatchObject({
    counts: {
      productServerLoaded: 0,
      roomBootLoaded: 0,
      metricsAggregatorLoaded: 0,
      dbOpens: 1,
      hubPublishes: 1,
    },
    healthStatus: 200,
    readyStatus: 200,
  });

  const archiveKeys = arrayField(result, 'archiveKeys');
  expect(archiveKeys.length).toBeGreaterThan(0);
  for (const key of archiveKeys) {
    expect(String(key)).toMatch(
      /^telemetry\/prd\/(traces|logs|metrics)\/\d{4}\/\d{2}\/\d{2}\/\d{2}\/\d+-[A-Za-z0-9_-]{1,64}\.json$/
    );
  }
  expect(
    archiveKeys.some((key) => String(key).startsWith('telemetry/prd/traces/'))
  ).toBe(true);
  const spans = extractExportedSpans(result);
  expect(spans).toContainEqual({
    service: SERVER_SERVICE_NAME,
    traceId: '11111111111111111111111111111111',
    name: 'worker.fetch',
  });
  expect(spans).toContainEqual({
    service: SERVER_SERVICE_NAME,
    traceId: '22222222222222222222222222222222',
    name: 'worker.fetch',
  });
  expect(spans).toContainEqual({
    service: SERVER_SERVICE_NAME,
    traceId: '22222222222222222222222222222222',
    name: 'db.open',
  });
}, 60_000);
