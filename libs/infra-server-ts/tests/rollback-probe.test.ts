import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { healthy, productTargets } from '@libs/infra-server-ts/rollback';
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

test('production probe targets use the canonical web host rather than redirecting apex', () => {
  const targets = productTargets(
    readFileSync(
      join(
        import.meta.dirname,
        '../../infra-shared-ts/tofu/envs/prd.tfvars.json'
      ),
      'utf8'
    ),
    JSON.stringify({
      brand: { domain: 'example.app' },
      technical: { namespace: 'example' },
    })
  );
  expect(targets.healthUrls).toEqual([
    'https://www.example.app/api/health/ready',
    'https://api.example.app/api/health/ready',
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

test('integrity, data, and index release jobs skip workspace generation on the serialized path', () => {
  const jobs = workflowJobs('deploy.yml');
  for (const id of ['release-integrity', 'release-data', 'release-indexes']) {
    const steps = jobs[id]?.steps ?? [];
    expect(
      steps.some((step) => step.uses === './.github/actions/setup'),
      id
    ).toBe(false);
    expect(
      steps.some((step) =>
        step.run?.includes('materialize-product-identity.ts')
      ),
      id
    ).toBe(true);
  }
});

test('data and index release steps reuse their materialized identity and promote defers mise cache saves', () => {
  const jobs = workflowJobs('deploy.yml');
  for (const id of ['release-data', 'release-indexes']) {
    const steps = jobs[id]?.steps ?? [];
    const materializeIdx = steps.findIndex((step) =>
      step.run?.includes('materialize-product-identity.ts')
    );
    const deployIdx = steps.findIndex((step) =>
      step.run?.includes('bun run deploy:local')
    );
    expect(materializeIdx, id).toBeGreaterThan(-1);
    expect(deployIdx, id).toBeGreaterThan(materializeIdx);
    expect(steps[deployIdx]?.env?.['PRODUCT_IDENTITY_PREPARED'], id).toBe(
      'configured'
    );
  }
  const promoteMise = jobs['release-promote']?.steps.find((step) =>
    step.uses?.startsWith('jdx/mise-action@')
  );
  expect(promoteMise?.with?.['cache_save_post']).toBe(true);
});

test('serialized release jobs install frozen workspace dependencies and keep mise saves off the critical path', () => {
  const jobs = workflowJobs('deploy.yml');
  for (const id of ['release-integrity', 'release-data', 'release-indexes']) {
    const steps = jobs[id]?.steps ?? [];
    const mise = steps.find((step) =>
      step.uses?.startsWith('jdx/mise-action@')
    );
    if (id === 'release-data')
      expect(mise?.with?.['cache_save'], id).toBe(false);
    else expect(mise?.with?.['cache_save_post'], id).toBe(true);
    if (id !== 'release-integrity') {
      expect(mise?.with?.['install_args'], id).toBe('bun');
    }
    const install = steps.find((step) =>
      step.run?.startsWith('bun install --frozen-lockfile --ignore-scripts')
    );
    expect(install?.run, id).toBe(
      'bun install --frozen-lockfile --ignore-scripts'
    );
  }
});

test('release-build persists the bounded Lingui macro transform cache across releases', () => {
  const jobs = workflowJobs('deploy.yml');
  const steps = jobs['release-build']?.steps ?? [];
  const cacheIdx = steps.findIndex(
    (step) =>
      step.uses?.startsWith('actions/cache@') &&
      step.with?.['path'] === '.cache/release-lingui-macro'
  );
  const buildIdx = steps.findIndex((step) =>
    step.run?.includes('bun run deploy:local build')
  );
  expect(cacheIdx).toBeGreaterThan(-1);
  expect(buildIdx).toBeGreaterThan(cacheIdx);
  expect(steps[buildIdx]?.env?.['LINGUI_MACRO_CACHE_DIR']).toBe(
    '${{ github.workspace }}/.cache/release-lingui-macro'
  );
});
