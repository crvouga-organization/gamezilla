import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promote } from '@product/infra-server/promote';
import { inspect } from '@product/infra-server/recover';
import { healthy, productTargets } from '@product/infra-server/rollback';
import { REQUEST, world } from './promotion-world';
import { workflowJobs } from './workflow-jobs.ts';

test('a failing probe says what answered, and sends the headers it was given', async () => {
  const url = 'https://app.test/api/health/ready';
  const sent: (string | null)[] = [];
  const lines: string[] = [];
  await expect(
    healthy(
      url,
      5000,
      { 'x-probe': 'candidate' },
      {
        send: async (_url, init) => {
          sent.push(new Headers(init.headers).get('x-probe'));
          return new Response('{"status":"fail"}', { status: 503 });
        },
        report: (line) => lines.push(line),
      }
    )
  ).resolves.toBe(false);
  expect(sent).toEqual(['candidate']);
  expect(lines).toEqual([`Probe ${url} answered 503: {"status":"fail"}`]);
});

function productionTargets() {
  return productTargets(
    readFileSync(
      join(import.meta.dirname, '../../infra-shared/tofu/envs/prd.tfvars.json'),
      'utf8'
    ),
    JSON.stringify({
      brand: { domain: 'example.app' },
      technical: { namespace: 'example' },
    })
  );
}

test('production probes exercise guest startup on the canonical web host', () => {
  expect(productionTargets().healthUrls).toEqual([
    'https://www.example.app/api/health/ready',
    'https://api.example.app/api/health/ready',
    'https://www.example.app/api/identity/anon/ensure',
  ]);
});

test('health probes refuse redirects so non-canonical hosts fail fast', async () => {
  const lines: string[] = [];
  await expect(
    healthy(
      'https://www.example.app/api/health/ready',
      5000,
      {},
      {
        send: async (_url, init) => {
          expect(init.redirect).toBe('error');
          throw new TypeError('redirect mode is set to error');
        },
        report: (line) => lines.push(line),
      }
    )
  ).resolves.toBe(false);
  expect(lines).toEqual(['Probe failed (transport, status 0)']);
});

test('release-build persists the bounded Lingui macro transform cache across releases', () => {
  const jobs = workflowJobs('deploy-web.yml');
  const steps = jobs['release-build']?.steps ?? [];
  const cacheIdx = steps.findIndex(
    (step) =>
      step.uses?.startsWith('actions/cache@') &&
      step.with?.['path'] === '.cache/release-lingui-macro'
  );
  const buildIdx = steps.findIndex((step) =>
    step.run?.includes('bun run apps/stack/scripts/release.ts build')
  );
  expect(cacheIdx).toBeGreaterThan(-1);
  expect(buildIdx).toBeGreaterThan(cacheIdx);
  expect(steps[buildIdx]?.env?.['LINGUI_MACRO_CACHE_DIR']).toBe(
    '${{ github.workspace }}/.cache/release-lingui-macro'
  );
});

const guest = 'https://www.example.app/api/identity/anon/ensure';
const missingDevice = { error: 'Missing x-anon-id for device binding' };

test.each([
  [401, missingDevice, true],
  [401, { error: 'Access denied' }, false],
  [500, { error: 'Internal server error' }, false],
  [200, { status: 'pass' }, false],
] as const)(
  'the guest probe checks the route response (%i, %j)',
  async (status, body, expected) => {
    const requests: Request[] = [];
    const ok = await healthy(
      guest,
      5000,
      {},
      {
        send: async (url, init) => {
          requests.push(new Request(url, init));
          return Response.json(body, { status });
        },
        report: () => undefined,
      }
    );
    const [request] = requests;
    expect(request?.method).toBe('POST');
    expect(request?.headers.has('x-anon-id')).toBe(false);
    expect(await request?.json()).toEqual({});
    expect(ok).toBe(expected);
  }
);

test('production smoke fails when only the product routes fail to boot', async () => {
  const { ports } = world({ relation: 'ahead' });
  await promote(ports, REQUEST);
  const result = await inspect({
    ...REQUEST,
    healthUrls: productionTargets().healthUrls,
    call: ports.call,
    ports: { ...ports, probe: async (url) => url !== guest },
  });
  expect(result).toBe('unhealthy');
});
