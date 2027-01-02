import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  dataOutputLines,
  webDeploySequence,
  writeReleaseData,
} from '@product/infra-server/release-outputs';
import { cloudflare, healthy } from '@product/infra-server/rollback';
import {
  bool,
  dict,
  either,
  isJsonRecord,
  list,
  num,
  optional,
  parseShape,
  shape,
  text,
} from '@product/infra-server/wire-shape';
import { readinessFixture } from './promotion-world';
import { workflowJobs } from './workflow-jobs';

const ROOT = join(import.meta.dirname, '../../../..');

const step = shape({
  uses: optional(text),
  run: optional(text),
  name: optional(text),
  with: optional(shape({ 'sparse-checkout': optional(text) })),
});

const job = shape({
  name: optional(text),
  needs: optional(either(text, list(text))),
  if: optional(text),
  'timeout-minutes': optional(num),
  concurrency: optional(shape({ group: text, 'cancel-in-progress': bool })),
  permissions: optional(dict(text)),
  env: optional(dict(text)),
  steps: list(step),
});

const deploy = parseShape(
  shape({ jobs: dict(job) }),
  Bun.YAML.parse(
    readFileSync(join(ROOT, '.github/workflows/deploy-web.yml'), 'utf8')
  ),
  'deploy workflow'
);
test('release delivery and recovery have independent execution and serialize traffic writes only', () => {
  expect(Object.keys(deploy.jobs)).toEqual([
    'release-build',
    'release-promote',
  ]);
  expect(deploy.jobs['release-build']?.needs).toBeUndefined();
  expect(deploy.jobs['release-promote']?.needs).toBeUndefined();
  const queue = {
    group: 'deploy-promote',
    queue: 'max',
    'cancel-in-progress': false,
  };
  expect(deploy.jobs['release-promote']?.concurrency).toEqual(queue);
  const manual = workflowJobs('repair-rollback.yml')['deploy-rollback'];
  expect(manual?.concurrency).toEqual(queue);
  expect(manual?.if).toContain("github.event_name == 'workflow_dispatch'");
  expect(manual?.if).toContain("github.ref == 'refs/heads/main'");
  const smoke = workflowJobs('verify-production-smoke.yml');
  expect(smoke['production-smoke']?.concurrency).toBeUndefined();
  expect(smoke['recovery']).toBeUndefined();
  expect(
    workflowJobs('repair-production.yml')['recovery']?.concurrency
  ).toEqual(queue);
  const confirm = workflowJobs('verify-recovery.yml')['confirm-rollback'];
  expect(confirm?.if).toContain('.github/workflows/repair-production.yml');
  expect(confirm?.if).toContain('.github/workflows/repair-rollback.yml');
  expect(confirm?.concurrency).toBeUndefined();
  expect(JSON.stringify(deploy)).not.toMatch(
    /factory|verify|smoke|canary|admission|attest|release-integrity/iu
  );
});

// regression: companion-audio-backfill-spent-the-release-budget
test('companion audio, billing and indexes run outside deployment', () => {
  for (const [file, command] of [
    ['deploy-companion-audio.yml', 'companion:generate'],
    ['deploy-database-indexes.yml', 'migrate:indexes'],
    ['ops-billing-sync.yml', 'billing:sync'],
  ] as const) {
    expect(JSON.stringify(deploy)).not.toContain(command);
    expect(JSON.stringify(workflowJobs(file))).toContain(command);
  }
});

test('the worker declares no routes or domains a promotion would have to apply', () => {
  const wrangler = parseShape(
    isJsonRecord,
    Bun.TOML.parse(
      readFileSync(join(ROOT, 'apps/stack/wrangler.toml'), 'utf8')
    ),
    'wrangler.toml'
  );
  for (const key of ['routes', 'route', 'custom_domains', 'zone_id']) {
    expect(wrangler[key], key).toBeUndefined();
  }
});

test('the new workflow epoch advances past old claims and is stable across retries', () => {
  const first = webDeploySequence('1');
  expect(first).toBeGreaterThan(1_000_000_000);
  expect(webDeploySequence('1')).toBe(first);
  expect(webDeploySequence('2')).toBe(first + 1);
  for (const invalid of [undefined, '0', '-1', '1.5', '9007199254740991'])
    expect(() => webDeploySequence(invalid)).toThrow();
});

test('the promotion reads the outcome and sequence of its own data claim', () => {
  const sequence = webDeploySequence('9');
  expect(dataOutputLines('applied', sequence)).toEqual([
    'data=applied',
    `sequence=${String(sequence)}`,
  ]);
});

test('data is written in order, and a newer release stops an older one before its schema', async () => {
  const world = (claim: 'claimed' | 'superseded', broken = '') => {
    const calls: string[] = [];
    const call = async (name: string) => {
      calls.push(name);
      if (name === broken) throw new Error(`${name} failed`);
    };
    return {
      calls,
      ports: {
        claim: async (sequence: number) => {
          await call(`claim ${String(sequence)}`);
          return claim;
        },
        migrate: () => call('migrate'),
        publishPolicy: () => call('policy'),
      },
    };
  };
  const newest = world('claimed');
  expect(await writeReleaseData(newest.ports, 9)).toBe('applied');
  expect(newest.calls).toEqual(['claim 9', 'migrate', 'policy']);
  const older = world('superseded');
  expect(await writeReleaseData(older.ports, 8)).toBe('superseded');
  expect(older.calls).toEqual(['claim 8']);
  const stopped = world('claimed', 'migrate');
  await expect(writeReleaseData(stopped.ports, 9)).rejects.toThrow('migrate');
  expect(stopped.calls).toEqual(['claim 9', 'migrate']);
});

const {
  postgres,
  pubsub,
  requestStart,
  healthyChecks,
  readyHeaders,
  checkProduction,
} = readinessFixture();

test('production readiness requires complete measurements for both provisioned services', async () => {
  const url = 'https://app.test/api/health/ready?probe=release';
  const valid = { status: 'pass', checks: healthyChecks };
  await expect(checkProduction(url, valid)).resolves.toBe(true);
  for (const checks of [
    { 'postgres:responseTime': [postgres] },
    { 'pubsub:responseTime': [pubsub] },
    { ...healthyChecks, 'pubsub:responseTime': [postgres] },
    { ...healthyChecks, 'postgres:responseTime': [pubsub] },
    {
      ...healthyChecks,
      'pubsub:responseTime': [{ ...pubsub, observedUnit: 'seconds' }],
    },
    {
      ...healthyChecks,
      'postgres:responseTime': [{ ...postgres, time: 'yesterday' }],
    },
    {
      ...healthyChecks,
      'pubsub:responseTime': [{ ...pubsub, time: undefined }],
    },
    {
      ...healthyChecks,
      'postgres:responseTime': [{ ...postgres, output: 'failed' }],
    },
    {
      ...healthyChecks,
      'pubsub:responseTime': [pubsub, { ...pubsub, status: 'fail' }],
    },
  ]) {
    await expect(
      checkProduction(url, { status: 'pass', checks })
    ).resolves.toBe(false);
  }
  await expect(checkProduction(url, { status: 'ok' })).resolves.toBe(false);
  for (const headers of [
    { ...readyHeaders, 'content-type': 'text/html' },
    { ...readyHeaders, 'cache-control': 'public, max-age=600' },
  ])
    await expect(checkProduction(url, valid, headers)).resolves.toBe(false);
});

test.each(['postgres:responseTime', 'pubsub:responseTime'] as const)(
  'production requires %s time within the measured request plus two seconds of skew',
  async (group) => {
    const url = 'https://app.test/api/health/ready';
    const [entry] = healthyChecks[group];
    const verify = (offset: number, elapsed = 80) =>
      checkProduction(
        url,
        {
          status: 'pass',
          checks: {
            ...healthyChecks,
            [group]: [
              { ...entry, time: new Date(requestStart + offset).toISOString() },
            ],
          },
        },
        readyHeaders,
        elapsed
      );
    await expect(verify(-2000)).resolves.toBe(true);
    await expect(verify(2080)).resolves.toBe(true);
    await expect(verify(-2001)).resolves.toBe(false);
    await expect(verify(2081)).resolves.toBe(false);
    await expect(verify(0, 5001)).resolves.toBe(false);
    await expect(verify(0, -1)).resolves.toBe(false);
    await expect(verify(0, Number.NaN)).resolves.toBe(false);
  }
);

test('probe reports a sanitized target and fixed failure summaries for untrusted responses', async () => {
  const lines: string[] = [];
  const url =
    'https://private-user:private-pass@internal.invalid/api/health/ready?data=private-url#private-fragment';
  const run = (send: () => Promise<Response>) =>
    healthy(
      url,
      5000,
      {},
      {
        send,
        report: (line) => lines.push(line),
        now: () => requestStart,
      }
    );
  await expect(
    run(async () => new Response('private-response', { status: 503 }))
  ).resolves.toBe(false);
  await expect(
    run(async () => Response.json({ output: 'private-json' }))
  ).resolves.toBe(false);
  await expect(
    run(async () => new Response('malformed-private-json'))
  ).resolves.toBe(false);
  await expect(
    run(async () => {
      throw new Error('private-transport ' + url);
    })
  ).resolves.toBe(false);
  expect(lines).toEqual([
    'Probe https://internal.invalid/api/health/ready answered 503: {"status":"fail"}',
    'Probe failed (readiness, status 200)',
    'Probe failed (response, status 200)',
    'Probe failed (transport, status 0)',
  ]);
});

test('provider failures cannot echo the request, response or exception into release diagnostics', async () => {
  const path =
    '/accounts/private-account/workers/scripts/private-app/deployments';
  const token = 'private-fixture-value';
  const failing = [
    async () =>
      Response.json(
        { success: false, errors: [{ message: token }] },
        { status: 403 }
      ),
    async () =>
      Response.json({
        success: true,
        result: {},
        errors: [{ message: token }],
      }),
    async () => new Response(token),
    async () => {
      throw new Error(token);
    },
  ];
  for (const send of failing) {
    await expect(cloudflare(token, send)('GET', path)).rejects.toThrow(
      /^Cloudflare GET (transport failed|answered (403|200))$/
    );
  }
  const call = cloudflare(token, async (url, init) => {
    expect(new URL(url).pathname).toBe('/client/v4' + path);
    expect(init.redirect).toBe('error');
    expect(new Headers(init.headers).get('authorization')).toBe(
      'Bearer ' + token
    );
    return Response.json({ success: true, errors: [], result: { ok: true } });
  });
  await expect(call('GET', path)).resolves.toEqual({ ok: true });
});
