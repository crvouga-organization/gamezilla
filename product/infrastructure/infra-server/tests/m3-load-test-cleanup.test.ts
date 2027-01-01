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
import {
  formatProbeTable,
  runReadOnlyScopeProbe,
} from '../scripts/m3-load-test-probe';
import { renderLoadTestWranglerConfig } from '../scripts/m3-load-test-worker';

const prd = ENV_FILES['prd'];
if (prd === undefined) throw new Error('missing prd environment');
const prodNames = envResourceNames(prd);

test('resolveTestTargets isolates branch, worker, bucket, and custom hostname', () => {
  const targets = resolveTestTargets('m3-load-test');
  expect(targets.branch).toBe('m3-load-test');
  expect(targets.hostname).toBe(`m3-load-test.${prd.cloudflare.zone_name}`);
  expect(targets.workerName).not.toBe(prodNames.worker);
  expect(targets.bucket).not.toBe(prodNames.bucket);
  expect(targets.hyperdriveName).not.toBe(prodNames.hyperdrive);
  expect(targets.s3TokenName).not.toBe(prodNames.s3_token);
});

test('assertIsolatedTargets rejects production branch, bucket, worker, and hostname', () => {
  const valid = resolveTestTargets('m3-load-test');
  expect(() => assertIsolatedTargets({ ...valid, branch: 'main' })).toThrow();
  expect(() =>
    assertIsolatedTargets({ ...valid, workerName: prodNames.worker })
  ).toThrow();
  expect(() =>
    assertIsolatedTargets({ ...valid, bucket: prodNames.bucket })
  ).toThrow();
  expect(() =>
    assertIsolatedTargets({ ...valid, hostname: prd.hosts.api })
  ).toThrow();
});

test('renderLoadTestWranglerConfig keeps workers_dev=false and rejects workers.dev origins', () => {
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
      apiOrigin: 'https://m3-load-test.example.com',
    }
  );
  expect(rendered['name']).toBe('example-m3-load-test');
  expect(rendered['workers_dev']).toBe(false);
  expect(rendered['preview_urls']).toBe(false);
  expect(rendered['routes']).toBeUndefined();
  expect(rendered['triggers']).toEqual({ crons: [] });
  expect(rendered['hyperdrive']).toEqual([
    { binding: 'HYPERDRIVE', id: 'hd-test-id' },
  ]);
  expect(() =>
    renderLoadTestWranglerConfig(
      { name: 'template' },
      {
        workerName: 'example-m3-load-test',
        hyperdriveId: 'hd-test-id',
        apiOrigin: 'https://example-m3-load-test.acct.workers.dev',
      }
    )
  ).toThrow();
});

test('verifyTestResourcesAbsent checks branch, worker, custom domain, and hyperdrive', async () => {
  const targets = resolveTestTargets('m3-load-test');
  const allAbsent: FetchFn = async (input) => {
    const url = String(input);
    if (url.includes('/hyperdrive/configs') || url.includes('/workers/domains'))
      return new Response(JSON.stringify({ success: true, result: [] }), {
        status: 200,
      });
    return new Response('', { status: 404 });
  };
  const absent = await verifyTestResourcesAbsent(allAbsent, targets, {
    cfToken: 'cf',
    psToken: { id: 'id', token: 'tok' },
  });
  expect(absent).toHaveLength(4);
  expect(absent.every((c) => c.absent)).toBe(true);
  expect(formatAbsenceTable(absent)).toContain(targets.hostname);

  const lingeringDomain: FetchFn = async (input) => {
    const url = String(input);
    if (url.includes('/workers/domains'))
      return new Response(
        JSON.stringify({
          success: true,
          result: [{ hostname: targets.hostname }],
        }),
        { status: 200 }
      );
    if (url.includes('/hyperdrive/configs'))
      return new Response(JSON.stringify({ success: true, result: [] }), {
        status: 200,
      });
    return new Response('', { status: 404 });
  };
  const failed = await verifyTestResourcesAbsent(lingeringDomain, targets, {
    cfToken: 'cf',
    psToken: { id: 'id', token: 'tok' },
  });
  expect(
    failed.find((c) => c.resource === 'Cloudflare custom domain')?.absent
  ).toBe(false);
});

test('runReadOnlyScopeProbe reports pass/fail per scope and redacts secrets', async () => {
  const targets = resolveTestTargets('m3-load-test');
  const stub: FetchFn = async (input) => {
    const url = String(input);
    if (url.includes('/graphql'))
      return new Response(JSON.stringify({ data: { viewer: {} } }), {
        status: 200,
      });
    if (url.includes('/workers/domains'))
      return new Response('forbidden super-secret-cf', { status: 403 });
    if (url.includes('/branches/main'))
      return new Response(JSON.stringify({ ready: true }), { status: 200 });
    if (url.includes('/branches'))
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    if (url.includes('/zones'))
      return new Response(JSON.stringify({ result: [{ id: 'z1' }] }), {
        status: 200,
      });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const results = await runReadOnlyScopeProbe(stub, targets, {
    cfToken: 'super-secret-cf',
    cfAnalyticsToken: 'analytics-tok',
    psToken: { id: 'ps-id', token: 'ps-secret' },
  });
  const table = formatProbeTable(results);
  expect(table).not.toContain('super-secret-cf');
  expect(table).toContain('[REDACTED]');
  expect(results.find((r) => r.scope.includes('custom domains'))?.ok).toBe(
    false
  );
  expect(
    results.find((r) => r.scope === 'Cloudflare GraphQL analytics')?.ok
  ).toBe(true);
});
