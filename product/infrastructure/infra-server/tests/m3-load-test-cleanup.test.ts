import { expect, test } from 'bun:test';
import { ENV_FILES } from '@product/infra-shared/envs';
import { envResourceNames } from '@product/infra-shared/naming';
import {
  assertIsolatedTargets,
  type FetchFn,
  formatAbsenceTable,
  resolveTestTargets,
  verifyTestResourcesAbsent,
} from '../scripts/m3-load-test-cleanup';
import { renderLoadTestWranglerConfig } from '../scripts/m3-load-test-worker';

const prd = ENV_FILES['prd'];
if (prd === undefined) throw new Error('missing prd environment');
const prodNames = envResourceNames(prd);

test('resolveTestTargets never collides with production names', () => {
  const targets = resolveTestTargets('m3-load-test');
  expect(targets.branch).toBe('m3-load-test');
  expect(targets.workerName).not.toBe(prodNames.worker);
  expect(targets.bucket).not.toBe(prodNames.bucket);
  expect(targets.hyperdriveName).not.toBe(prodNames.hyperdrive);
  expect(targets.s3TokenName).not.toBe(prodNames.s3_token);
});

test('assertIsolatedTargets rejects production branch, bucket, and worker names', () => {
  const valid = resolveTestTargets('m3-load-test');
  expect(() => assertIsolatedTargets({ ...valid, branch: 'main' })).toThrow();
  expect(() =>
    assertIsolatedTargets({ ...valid, workerName: prodNames.worker })
  ).toThrow();
  expect(() =>
    assertIsolatedTargets({ ...valid, bucket: prodNames.bucket })
  ).toThrow();
});

test('renderLoadTestWranglerConfig sets workers_dev=true with no routes or prod bindings', () => {
  const rendered = renderLoadTestWranglerConfig(
    {
      name: 'template',
      main: '.cache/worker-modules/worker.js',
      assets: { directory: './dist', binding: 'ASSETS' },
      routes: [{ pattern: 'api.example.com/*' }],
      vars: { KEEP: '1' },
    },
    {
      workerName: 'example-m3-load-test',
      hyperdriveId: 'hd-test-id',
      apiOrigin: 'https://example-m3-load-test.acct.workers.dev',
    }
  );
  expect(rendered['name']).toBe('example-m3-load-test');
  expect(rendered['workers_dev']).toBe(true);
  expect(rendered['preview_urls']).toBe(false);
  expect(rendered['routes']).toBeUndefined();
  expect(rendered['triggers']).toEqual({ crons: [] });
  expect(rendered['hyperdrive']).toEqual([
    { binding: 'HYPERDRIVE', id: 'hd-test-id' },
  ]);
  expect(rendered['vars']).toMatchObject({
    DEPLOYMENT_ENVIRONMENT: 'm3-load-test',
    DEPLOYMENT_PROTECTION: 'standard',
    BILLING_PROVIDER: 'none',
  });
});

test('verifyTestResourcesAbsent treats 404 and empty lists as absent, 403/200 as failures', async () => {
  const targets = resolveTestTargets('m3-load-test');
  const allAbsent: FetchFn = async (input) => {
    const url = String(input);
    if (url.includes('/hyperdrive/configs'))
      return new Response(JSON.stringify({ success: true, result: [] }), {
        status: 200,
      });
    return new Response('', { status: 404 });
  };
  const absent = await verifyTestResourcesAbsent(allAbsent, targets, {
    cfToken: 'cf',
    psToken: { id: 'id', token: 'tok' },
  });
  expect(absent.every((c) => c.absent)).toBe(true);
  expect(formatAbsenceTable(absent)).toContain('absent');

  const authFailure: FetchFn = async (input) => {
    const url = String(input);
    if (url.includes('/branches/')) return new Response('', { status: 403 });
    if (url.includes('/hyperdrive/configs'))
      return new Response(
        JSON.stringify({
          success: true,
          result: [{ name: targets.hyperdriveName }],
        }),
        { status: 200 }
      );
    return new Response('', { status: 404 });
  };
  const failed = await verifyTestResourcesAbsent(authFailure, targets, {
    cfToken: 'cf',
    psToken: { id: 'id', token: 'tok' },
  });
  expect(failed.find((c) => c.resource === 'PlanetScale branch')?.absent).toBe(
    false
  );
  expect(
    failed.find((c) => c.resource === 'Cloudflare Hyperdrive config')?.absent
  ).toBe(false);
});
