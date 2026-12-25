import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { promote } from '@product/infra-server/promote';
import { rollbackWorstCaseSeconds } from '@product/infra-server/release-health';
import {
  dataOutputLines,
  parseClaimRecord,
  releaseOutputLines,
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

import {
  NEW_VERSION,
  OLD_VERSION,
  REQUEST,
  readinessFixture,
  world,
} from './promotion-world';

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
    readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8')
  ),
  'deploy workflow'
);
const budgets = parseShape(
  shape({
    stages: shape({
      release: shape({
        ceilingSeconds: num,
        minimumRemainingSeconds: dict(
          shape({ beforeSetup: num, beforeProduction: optional(num) })
        ),
      }),
    }),
    throughput: shape({
      rollbackSeconds: num,
      serializedJobs: dict(
        shape({ concurrencyGroup: text, budgetSeconds: num })
      ),
    }),
  }),
  JSON.parse(
    readFileSync(
      join(ROOT, 'platform/build/workspace-cli-harness/ci-budgets.json'),
      'utf8'
    )
  ),
  'ci-budgets.json'
);

test('builds run concurrently per commit while every traffic writer shares a queue', () => {
  expect(deploy.jobs['release-build']?.concurrency).toEqual({
    group: 'release-build-${{ github.sha }}',
    'cancel-in-progress': false,
  });
  const trafficQueue = {
    group: 'deploy-promote',
    queue: 'max',
    'cancel-in-progress': false,
  };
  for (const id of [
    'release-promote',
    'release-promote-migration',
    'deploy-rollback',
    'release-recover',
  ]) {
    expect(deploy.jobs[id]?.concurrency, id).toEqual(trafficQueue);
  }
  const serialized = Object.entries(deploy.jobs)
    .filter(([id]) => id !== 'deploy-rollback' && id !== 'release-recover')
    .filter(([, job]) => !job.concurrency?.group.includes('${{'))
    .map(([id, job]) => [id, job.concurrency?.group]);
  expect(Object.fromEntries(serialized)).toEqual(
    Object.fromEntries(
      Object.entries(budgets.throughput.serializedJobs).map(([id, job]) => [
        id,
        job.concurrencyGroup,
      ])
    )
  );
});

test('the serialized promotion installs no workspace and ships through one script', () => {
  const promote = present(
    deploy.jobs['release-promote'],
    "deploy.jobs['release-promote']"
  );
  expect(promote.steps.some((s) => s.uses?.startsWith('./'))).toBe(false);
  expect(promote.steps.some((s) => /\bbun\b/.test(s.run ?? ''))).toBe(false);
  expect(promote.steps.some((s) => s.run?.includes('scripts/promote.ts'))).toBe(
    true
  );
  expect(promote.needs).toEqual([
    'release-integrity',
    'release-build',
    'release-data',
  ]);
  expect(promote.if).toContain("outputs.mode == 'version'");
  expect(promote.if).toContain("needs.release-data.outputs.data == 'applied'");
});

test('every release job declares its remaining-time minimums from the budget file', () => {
  const minimums = budgets.stages.release.minimumRemainingSeconds;
  for (const [id, minimum] of Object.entries(minimums)) {
    const env = deploy.jobs[id]?.env;
    expect(env?.['RELEASE_MINIMUM_BEFORE_SETUP'], id).toBe(
      String(minimum.beforeSetup)
    );
    expect(env?.['RELEASE_MINIMUM_BEFORE_PRODUCTION'], id).toBe(
      String(minimum.beforeProduction)
    );
  }
});

test('release and recovery jobs stay inside the release ceiling', () => {
  for (const [id, job] of Object.entries(deploy.jobs)) {
    expect(job['timeout-minutes'], id).toBeDefined();
    if (id === 'deploy-rollback') continue;
    expect((job['timeout-minutes'] ?? 0) * 60, id).toBeLessThanOrEqual(
      budgets.stages.release.ceilingSeconds
    );
  }
});

test('only failed or interrupted promotion can trigger automatic recovery', () => {
  const recover = present(
    deploy.jobs['release-recover'],
    "deploy.jobs['release-recover']"
  );
  expect(recover.name).toBe('Recover production');
  expect(recover.if).toContain('always()');
  expect(recover.if).not.toContain('cancelled()');
  expect(recover.if).toContain("needs.release-promote.result == 'failure'");
  expect(recover.if).toContain(
    "needs.release-build.result == 'success' && needs.release-data.result == 'success' && ("
  );
  expect(recover.if).toContain("needs.release-promote.result == 'cancelled'");
  expect(recover.if).toContain(
    "needs.release-promote-migration.result == 'cancelled'"
  );
  expect(recover.steps.some((s) => s.uses?.startsWith('./'))).toBe(false);
});

test('rollback verification fits the rollback budget in the budget file', () => {
  expect(budgets.throughput.rollbackSeconds).toBe(30);
  expect(rollbackWorstCaseSeconds({ reads: 3 })).toBeLessThanOrEqual(
    budgets.throughput.rollbackSeconds
  );
});

test('a built version reports its mode and id to the promotion', () => {
  expect(releaseOutputLines({ mode: 'version', versionId: 'v1' })).toEqual([
    'mode=version',
    'version_id=v1',
  ]);
  expect(releaseOutputLines({ mode: 'migration' })).toEqual([
    'mode=migration',
    'version_id=',
  ]);
});

test('release data is published by one serialized job that every shipping job waits for', () => {
  const data = present(
    deploy.jobs['release-data'],
    "deploy.jobs['release-data']"
  );
  expect(data.concurrency).toEqual({
    group: 'release-data',
    'cancel-in-progress': false,
  });
  expect(data.steps.some((s) => s.run?.includes('deploy:local data'))).toBe(
    true
  );
  const build = present(
    deploy.jobs['release-build'],
    "deploy.jobs['release-build']"
  );
  expect(build.steps.some((s) => s.run?.includes('deploy:local data'))).toBe(
    false
  );
  expect(deploy.jobs['release-data']?.needs).toEqual(['release-integrity']);
  expect(deploy.jobs['release-build']?.needs).toBeUndefined();
  for (const id of ['release-promote', 'release-promote-migration']) {
    const job = present(deploy.jobs[id], 'deploy.jobs[id]');
    expect(job.needs, id).toEqual([
      'release-integrity',
      'release-build',
      'release-data',
    ]);
    expect(job.if, id).toContain(
      "needs.release-data.outputs.data == 'applied'"
    );
  }
  for (const id of ['release-indexes']) {
    const job = present(deploy.jobs[id], 'deploy.jobs[id]');
    expect(job.needs, id).toEqual(['release-build', 'release-data']);
    expect(job.if, id).toContain(
      "needs.release-data.outputs.data == 'applied'"
    );
  }
  expect(deploy.jobs['release-recover']?.if).toContain(
    "needs.release-data.result == 'success'"
  );
});

// regression: companion-audio-backfill-spent-the-release-budget
test('companion audio is generated off the release path and stops inside the budget', () => {
  const generating = Object.entries(deploy.jobs).filter(([, entry]) =>
    entry.steps.some((s) => s.run?.includes('companion:generate'))
  );
  expect(generating.map(([id]) => id)).toEqual(['release-companion-audio']);
  for (const [id, entry] of Object.entries(deploy.jobs)) {
    expect([entry.needs ?? []].flat(), id).not.toContain(
      'release-companion-audio'
    );
  }
  const command = generating[0]?.[1].steps.find((s) =>
    s.run?.includes('companion:generate')
  )?.run;
  expect(command).toContain('--stop-at="$(( RELEASE_DEADLINE - 30 ))"');
});

test('the promotion reads the committed cron schedule through its sparse checkout', () => {
  const promote = present(
    deploy.jobs['release-promote'],
    "deploy.jobs['release-promote']"
  );
  expect(promote.steps.some((s) => s.run?.includes('scripts/promote.ts'))).toBe(
    true
  );
  const checkout = promote.steps.find((s) =>
    s.uses?.startsWith('actions/checkout@')
  );
  expect(checkout?.with?.['sparse-checkout']).toContain(
    'apps/stack/wrangler.toml'
  );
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

test('a build reports whether its data was published', () => {
  expect(dataOutputLines('applied')).toEqual(['data=applied']);
  expect(parseClaimRecord('{"sequence":9,"outcome":"claimed"}')).toBe(
    'applied'
  );
  expect(parseClaimRecord('{"sequence":9,"outcome":"superseded"}')).toBe(
    'superseded'
  );
  expect(() => parseClaimRecord('{}')).toThrow('no outcome');
});

test('automated release jobs enforce factory-paused while rollback and recovery stay available', () => {
  for (const id of [
    'release-build',
    'release-integrity',
    'release-data',
    'release-promote',
    'release-promote-migration',
    'release-companion-audio',
    'release-indexes',
  ]) {
    const entry = present(deploy.jobs[id], id);
    expect(entry.permissions?.['issues'], id).toBe('read');
    expect(
      entry.steps.some((s) => (s.run ?? '').includes('labels=factory-paused')),
      id
    ).toBe(true);
  }
  for (const id of ['deploy-rollback', 'release-recover']) {
    const entry = present(deploy.jobs[id], id);
    expect(
      entry.steps.some((s) => (s.run ?? '').includes('factory-paused')),
      id
    ).toBe(false);
  }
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

for (const fault of ['baseline', 'canary', 'candidate', 'recovery'] as const) {
  test(`a missing PubSub binding during ${fault} cannot certify a production release`, async () => {
    const w = world({ relation: 'ahead', schedules: [] });
    const ports = {
      ...w.ports,
      probe: async (
        url: string,
        _timeout: number,
        headers?: Readonly<Record<string, string>>
      ) => {
        if (url.includes('artifact-provenance.json')) return true;
        const partial =
          url === REQUEST.healthUrls[1] &&
          (fault === 'baseline' ||
            (fault === 'canary' &&
              headers?.['Cloudflare-Workers-Version-Overrides'] ===
                `${REQUEST.workerName}="${NEW_VERSION}"`) ||
            w.live() === NEW_VERSION ||
            (fault === 'recovery' && w.posts.length > 1));
        return checkProduction(url, {
          status: 'pass',
          checks: partial
            ? { 'postgres:responseTime': [postgres] }
            : healthyChecks,
        });
      },
    };
    const verdict = {
      baseline: 'healthy baseline',
      canary: 'recovery health checks passed',
      candidate: 'recovery health checks passed',
      recovery: 'rollback did not restore health',
    };
    await expect(promote(ports, REQUEST)).rejects.toThrow(verdict[fault]);
    expect(w.live()).toBe(OLD_VERSION);
    const expectedWrites = {
      baseline: 0,
      canary: 2,
      candidate: 3,
      recovery: 3,
    };
    expect(w.posts).toHaveLength(expectedWrites[fault]);
    expect(w.puts).toEqual([]);
  });
}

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
