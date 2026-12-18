import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { spawnOwned } from '@pkgs/dev-owner-server-ts/dev-owner-spawn';

function parseJsonRecord(raw: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Expected JSON object from fixture');
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    out[key] = value;
  }
  return out;
}

async function runFixture(...args: string[]): Promise<Record<string, unknown>> {
  const child = spawnOwned(
    process.execPath,
    [
      '--no-env-file',
      join(import.meta.dir, 'worker-readiness-cold-path.fixture.ts'),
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
  const lastLine = stdout.trim().split('\n').at(-1) ?? '';
  return parseJsonRecord(lastLine);
}

// regression: cold-api-readiness-boots-product-server
test('a cold readiness probe answers before composing the product server and warms it in the background', async () => {
  const result = await runFixture();
  expect(result).toMatchObject({
    status: 200,
    contentType: 'application/health+json',
    cacheControl: 'no-store',
    composedWhenAnswered: 0,
    composedAfterBackground: 1,
    queried: 1,
    disconnected: 1,
    hubPublishes: 1,
    preparedGames: 0,
  });
  expect(result['body']).toMatchObject({
    status: 'pass',
    checks: {
      'postgres:responseTime': [expect.objectContaining({ status: 'pass' })],
      'pubsub:responseTime': [expect.objectContaining({ status: 'pass' })],
    },
  });
}, 60_000);

test('a cold readiness probe still refuses misconfigured auth or API URL with 503', async () => {
  const missingAuth = await runFixture('--missing-auth');
  expect(missingAuth).toMatchObject({
    status: 503,
    body: { error: 'api misconfigured' },
    queried: 0,
  });

  const missingApiUrl = await runFixture('--missing-api-url');
  expect(missingApiUrl).toMatchObject({
    status: 503,
    body: { error: 'api misconfigured' },
    queried: 0,
  });
}, 60_000);
