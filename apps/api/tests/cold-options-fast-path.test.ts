import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { spawnOwned } from '@platform/dev-owner-server/dev-owner-spawn';

async function runFixture(): Promise<unknown> {
  const child = spawnOwned(
    process.execPath,
    [
      '--no-env-file',
      join(import.meta.dir, 'cold-options-fast-path.fixture.ts'),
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

function stringField(value: unknown, key: string): string {
  if (typeof value !== 'object' || value === null || !(key in value)) {
    return '';
  }
  const field: unknown = Reflect.get(value, key);
  return typeof field === 'string' ? field : '';
}

// regression: loads-wait-for-cold-api-boot-after-preflight
test('cold OPTIONS preflight answers before loading product-server and warms it in the background', async () => {
  const result = await runFixture();
  expect(result).toMatchObject({
    deniedStatus: 403,
    backgroundAfterDenied: 0,
    allowedStatus: 204,
    allowedOrigin: 'https://www.example.app',
    allowedMaxAge: '86400',
    backgroundAfterAllowed: 1,
    countsBeforeWaitUntil: {
      productServerLoaded: 0,
      warmProductAppCalls: 0,
      telemetryLoaded: 0,
    },
    countsAfterWaitUntil: {
      productServerLoaded: 1,
      warmProductAppCalls: 1,
      telemetryLoaded: 0,
    },
  });
  const allowHeaders = stringField(result, 'allowedHeaders')
    .split(',')
    .map((header) => header.trim().toLowerCase());
  expect(allowHeaders).toEqual(
    expect.arrayContaining([
      'authorization',
      'content-type',
      'traceparent',
      'x-anon-id',
      'x-sync-protocol',
    ])
  );
}, 60_000);
