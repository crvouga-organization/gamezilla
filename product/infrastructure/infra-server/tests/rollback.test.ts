import { expect, test } from 'bun:test';
import {
  type Deployment,
  deploymentsOf,
} from '@libs/infra-server-ts/cloudflare-wire';
import { type PromotePorts, promote } from '@libs/infra-server-ts/promote';
import { liveRelease } from '@libs/infra-server-ts/promotion';
import { recover } from '@libs/infra-server-ts/recover';
import {
  PROMOTION_SMOKE_POLICY,
  RECOVERY_SMOKE_POLICY,
} from '@libs/infra-server-ts/release-health';
import {
  type CloudflareCall,
  productTargets,
  rollback,
  rollbackTarget,
} from '@libs/infra-server-ts/rollback';
import {
  cloudflare,
  deployed,
  lostRollbackResponse,
  NEW_VERSION,
  nextCreatedOn,
  OLD_VERSION,
  REQUEST,
  world,
} from './promotion-world.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const D = '44444444-4444-4444-8444-444444444444';

test('rollback picks the version live before the current one', () => {
  expect(rollbackTarget([deployed(A), deployed(B), deployed(C)])).toBe(B);
});

test('the listing order does not matter', () => {
  const history = [deployed(A), deployed(B), deployed(C)];
  expect(rollbackTarget([...history].reverse())).toBe(B);
});

// regression: rollback-returns-to-a-failed-version
test('a version a rollback moved away from is never picked again', () => {
  const history = [
    deployed(A),
    deployed(B),
    deployed(C),
    deployed(B, 'rollback from C to B'),
  ];
  expect(rollbackTarget(history)).toBe(A);
});

test('a failed smoke check counts as a rollback', () => {
  const history = [
    deployed(A),
    deployed(B),
    deployed(C),
    deployed(B, 'rollback: abc123 failed its smoke check'),
    deployed(D),
  ];
  expect(rollbackTarget(history)).toBe(B);
});

test('a rolled-back canary abandons only the failing candidate version', () => {
  const split: Deployment = {
    created_on: nextCreatedOn(),
    versions: [
      { version_id: B, percentage: 90 },
      { version_id: C, percentage: 10 },
    ],
    annotations: { 'workers/message': 'canary 10%: abc123' },
  };
  const history = [
    deployed(A),
    deployed(B),
    split,
    deployed(B, 'rollback: abc123 failed canary'),
    deployed(D),
  ];
  expect(rollbackTarget(history)).toBe(B);
});

test('a Worker with no earlier good version has no target', () => {
  expect(rollbackTarget([deployed(A)])).toBeUndefined();
  expect(
    rollbackTarget([deployed(A), deployed(B), deployed(A, 'rollback to A')])
  ).toBeUndefined();
});

test('rolling back sends all traffic to the target in one deployment', async () => {
  const { call, posts, paths } = cloudflare([deployed(A), deployed(B)]);
  const result = await rollback({ call, accountId: 'acct', workerName: 'w' });
  expect(result).toEqual({ from: B, to: A });
  expect(paths).toEqual([
    '/accounts/acct/workers/scripts/w/deployments?force=true',
  ]);
  expect(posts).toEqual([
    {
      strategy: 'percentage',
      versions: [{ version_id: A, percentage: 100 }],
      annotations: { 'workers/message': `rollback from ${B} to ${A}` },
    },
  ]);
});

test('a named version wins, and must be a version id', async () => {
  const { call, posts } = cloudflare([deployed(A), deployed(B), deployed(C)]);
  await expect(
    rollback({ call, accountId: 'acct', workerName: 'w', versionId: A })
  ).resolves.toEqual({ from: C, to: A });
  await expect(
    rollback({ call, accountId: 'acct', workerName: 'w', versionId: 'nope' })
  ).rejects.toThrow('not a Worker version id');
  expect(posts).toHaveLength(1);
});

test('rolling back to the live version or to nothing changes nothing', async () => {
  const { call, posts } = cloudflare([deployed(A)]);
  await expect(
    rollback({ call, accountId: 'acct', workerName: 'w' })
  ).rejects.toThrow('no earlier healthy version');
  await expect(
    rollback({ call, accountId: 'acct', workerName: 'w', versionId: A })
  ).rejects.toThrow('already live');
  expect(posts).toHaveLength(0);
});

test('rollback checks the canonical web and API hosts used by forward deployment', () => {
  const targets = productTargets(
    JSON.stringify({
      worker: { name: '{namespace}-prod' },
      hosts: { apex: '{domain}', web: 'www.{domain}', api: 'api.{domain}' },
    }),
    JSON.stringify({
      brand: { domain: 'example.app' },
      technical: { namespace: 'example' },
    })
  );
  expect(targets).toEqual({
    workerName: 'example-prod',
    healthUrls: [
      'https://www.example.app/api/health/ready',
      'https://api.example.app/api/health/ready',
    ],
  });
});

test('an explicit rollback cannot select a failed or unobserved version', async () => {
  const { call, posts } = cloudflare([
    deployed(A),
    deployed(B),
    deployed(A, 'rollback: failed'),
    deployed(C),
  ]);
  for (const versionId of [B, D]) {
    await expect(
      rollback({ call, accountId: 'acct', workerName: 'w', versionId })
    ).rejects.toThrow('never fully deployed');
  }
  expect(posts).toHaveLength(0);
});

test('a successful submission without rollback traffic is inconclusive', async () => {
  const history = [deployed(A), deployed(B)];
  let writes = 0;
  const call: CloudflareCall = async (method) => {
    if (method === 'POST') writes += 1;
    return { deployments: history };
  };
  await expect(
    rollback({ call, accountId: 'acct', workerName: 'w' })
  ).rejects.toThrow('could not be confirmed');
  expect(writes).toBe(1);
});

test('the promotion and rollback history orders provider offsets by actual time', () => {
  const entries = deploymentsOf({
    deployments: [
      { ...deployed(A), created_on: '2026-04-01T11:45:00+02:00' },
      { ...deployed(B), created_on: '2026-04-01T10:00:00Z' },
    ],
  });
  expect(liveRelease(entries).versionId).toBe(B);
  expect(rollbackTarget(entries)).toBe(A);
});

for (const stage of ['canary', 'full'] as const) {
  test(`a runner interrupted after the ${stage} switch recovers once using the verified predecessor`, async () => {
    const phase = stage === 'canary' ? 1 : 2;
    const w = world({
      relation: 'ahead',
      healthy: (version) => version === OLD_VERSION,
    });
    const ports: PromotePorts = {
      ...w.ports,
      call: async (...args) => {
        const result = await w.ports.call(...args);
        if (args[0] === 'POST' && w.posts.length === phase)
          throw new Error('runner interrupted');
        return result;
      },
    };
    await expect(promote(ports, REQUEST)).rejects.toThrow('runner interrupted');
    expect(w.posts).toHaveLength(phase);
    expect(w.live()).toBe(stage === 'canary' ? OLD_VERSION : NEW_VERSION);
    const options = { ...REQUEST, call: w.ports.call, ports: w.ports };
    await expect(recover({ ...options, previous: C })).rejects.toThrow(
      'verified rollback target'
    );
    expect(w.posts).toHaveLength(phase);
    await expect(recover(options)).resolves.toEqual({
      action: 'rolled-back',
      from: NEW_VERSION,
      to: OLD_VERSION,
    });
    expect(w.posts[phase]?.versions).toEqual([
      { version_id: OLD_VERSION, percentage: 100 },
    ]);
    await expect(recover(options)).resolves.toEqual({ action: 'none' });
    expect(w.posts).toHaveLength(phase + 1);
  });
}

test('automatic recovery cannot substitute an older eligible Worker for the verified predecessor', async () => {
  const earlier = deployed(A);
  const prior = deployed(B);
  const latest = deployed(C);
  const newest = {
    ...latest,
    created_on: new Date(latest.created_on).toISOString(),
  };
  const { call, posts } = cloudflare([earlier, prior, newest]);
  await expect(
    rollback({
      call,
      accountId: 'acct',
      workerName: 'w',
      expectedDeployment: newest,
      versionId: A,
    })
  ).rejects.toThrow('verified rollback target');
  expect(posts).toHaveLength(0);
});

test('ambiguous deployment times block traffic changes even if the provider changes order', async () => {
  const older = { ...deployed(A), created_on: '2026-10-01T10:00:00Z' };
  const newer = { ...deployed(B), created_on: '2026-10-01T11:00:00+01:00' };
  for (const history of [
    [older, newer],
    [newer, older],
  ]) {
    const { call, posts } = cloudflare(history);
    await expect(
      rollback({ call, accountId: 'acct', workerName: 'w' })
    ).rejects.toThrow('Ambiguous Cloudflare deployment chronology');
    expect(posts).toEqual([]);
  }
});

async function lostFullResponse() {
  const w = world({ relation: 'ahead', schedules: [] });
  const ports: PromotePorts = {
    ...w.ports,
    call: async (...args) => {
      const result = await w.ports.call(...args);
      if (args[0] === 'POST' && w.posts.length === 2)
        throw new Error('lost response after full switch');
      return result;
    },
  };
  await expect(promote(ports, REQUEST)).rejects.toThrow('lost response');
  expect(w.live()).toBe(NEW_VERSION);
  expect(w.puts).toHaveLength(0);
  return w;
}

test('retry after a lost response checks readiness and manifest before reconciling schedules once', async () => {
  const w = await lostFullResponse();
  const probes: string[] = [];
  const ports: PromotePorts = {
    ...w.ports,
    probe: async (url) => {
      expect(w.puts).toHaveLength(0);
      probes.push(url);
      return true;
    },
  };
  await expect(promote(ports, REQUEST)).resolves.toEqual({
    kind: 'skipped',
    reason: 'already live',
  });
  expect(probes).toEqual([
    ...REQUEST.healthUrls,
    `https://app.test/artifact-provenance.json?sha256=${REQUEST.manifest}`,
  ]);
  expect(w.posts).toHaveLength(2);
  expect(w.puts).toEqual([[{ cron: '* * * * *' }]]);
});

for (const failure of ['readiness', 'manifest', 'outage'] as const) {
  test(`retry after a lost response rolls back a failed ${failure} check before schedules`, async () => {
    const w = await lostFullResponse();
    const ports: PromotePorts = {
      ...w.ports,
      probe: async (url) => {
        if (failure === 'outage') return false;
        if (w.live() === OLD_VERSION) return true;
        const manifest = url.includes('artifact-provenance.json');
        return failure === 'manifest' ? !manifest : manifest;
      },
    };
    await expect(promote(ports, REQUEST)).rejects.toThrow(
      failure === 'outage'
        ? 'rollback did not restore health'
        : 'recovery health checks passed'
    );
    expect(w.live()).toBe(OLD_VERSION);
    expect(w.posts).toHaveLength(3);
    expect(w.posts[2]?.versions).toEqual([
      { version_id: OLD_VERSION, percentage: 100 },
    ]);
    expect(w.puts).toHaveLength(0);
  });
}

test('a retry cannot roll back to a different predecessor from the signed upload', async () => {
  const w = await lostFullResponse();
  await expect(
    promote(
      { ...w.ports, probe: async () => false },
      { ...REQUEST, previous: C }
    )
  ).rejects.toThrow('verified rollback target');
  expect(w.posts).toHaveLength(2);
  expect(w.puts).toHaveLength(0);
});

test('alternating readiness and manifest failures never authorize schedules', async () => {
  const w = await lostFullResponse();
  const intervals: number[] = [];
  const probes: string[] = [];
  const ports: PromotePorts = {
    ...w.ports,
    sleep: async (ms) => {
      intervals.push(ms);
    },
    probe: async (url) => {
      if (w.live() === OLD_VERSION) return true;
      probes.push(url);
      const manifest = url.includes('artifact-provenance.json');
      return manifest === (intervals.length % 2 === 1);
    },
  };
  await expect(promote(ports, REQUEST)).rejects.toThrow(
    'recovery health checks passed'
  );
  const { attempts, intervalMs } = PROMOTION_SMOKE_POLICY;
  expect(intervals).toEqual(
    Array.from({ length: attempts - 1 }, () => intervalMs)
  );
  expect(probes).toHaveLength(attempts * (REQUEST.healthUrls.length + 1));
  expect(w.live()).toBe(OLD_VERSION);
  expect(w.posts).toHaveLength(3);
  expect(w.puts).toEqual([]);
});

test('recovery cannot combine healthy hosts from different rounds', async () => {
  const w = await lostFullResponse();
  const healthUrls = REQUEST.healthUrls.map((url) => url + '?trace=private');
  const probes: string[] = [];
  const intervals: number[] = [];
  const ports: PromotePorts = {
    ...w.ports,
    sleep: async (ms) => {
      if (w.live() === OLD_VERSION) intervals.push(ms);
    },
    probe: async (url) => {
      if (w.live() === NEW_VERSION) return false;
      probes.push(url);
      return url === healthUrls[intervals.length % 2];
    },
  };
  await expect(
    recover({ ...REQUEST, healthUrls, ports, call: ports.call })
  ).rejects.toThrow(`${REQUEST.healthUrls[0]} does not answer ok`);
  expect(probes).toEqual([...healthUrls, ...healthUrls]);
  expect(intervals).toEqual([RECOVERY_SMOKE_POLICY.intervalMs]);
  expect(w.live()).toBe(OLD_VERSION);
  expect(w.posts).toHaveLength(3);
  expect(w.puts).toEqual([]);
});

test('a transient failure permits schedule sync after all targets pass together', async () => {
  const w = await lostFullResponse();
  const probes: string[] = [];
  const ports: PromotePorts = {
    ...w.ports,
    probe: async (url) => {
      probes.push(url);
      return probes.length > 1;
    },
  };
  await expect(promote(ports, REQUEST)).resolves.toEqual({
    kind: 'skipped',
    reason: 'already live',
  });
  const targets = [
    ...REQUEST.healthUrls,
    `https://app.test/artifact-provenance.json?sha256=${REQUEST.manifest}`,
  ];
  expect(probes).toEqual([...targets, ...targets]);
  expect(w.live()).toBe(NEW_VERSION);
  expect(w.posts).toHaveLength(2);
  expect(w.puts).toEqual([[{ cron: '* * * * *' }]]);
});

for (const fault of ['accepted', 'outage'] as const) {
  test(`a lost automatic rollback response still verifies traffic and recovery (${fault})`, async () => {
    const w = await lostFullResponse();
    const drill = lostRollbackResponse(w, fault);
    await expect(promote(drill.ports, REQUEST)).rejects.toThrow(
      fault === 'accepted'
        ? 'recovery health checks passed'
        : 'rollback did not restore health'
    );
    expect(drill.writes()).toBe(1);
    expect(drill.confirmations()).toBe(1);
    expect(drill.probes).toEqual(
      fault === 'accepted'
        ? REQUEST.healthUrls
        : [...REQUEST.healthUrls, ...REQUEST.healthUrls]
    );
    expect(w.live()).toBe(OLD_VERSION);
    expect(w.puts).toEqual([]);
  });
}

test('an interrupted release verifies an accepted rollback despite a lost response and never repeats it', async () => {
  const w = await lostFullResponse();
  const drill = lostRollbackResponse(w, 'accepted');
  const options = { ...REQUEST, ports: drill.ports, call: drill.ports.call };
  await expect(recover(options)).resolves.toEqual({
    action: 'rolled-back',
    from: NEW_VERSION,
    to: OLD_VERSION,
  });
  expect(drill.confirmations()).toBe(1);
  expect(drill.probes).toEqual(REQUEST.healthUrls);
  await expect(recover(options)).resolves.toEqual({ action: 'none' });
  expect(drill.writes()).toBe(1);
  expect(w.puts).toEqual([]);
});

for (const fault of [
  'ignored',
  'foreign',
  'intervening',
  'unreadable',
] as const) {
  test(`a lost rollback response with ${fault} traffic evidence is inconclusive`, async () => {
    const w = await lostFullResponse();
    const drill = lostRollbackResponse(w, fault);
    const options = { ...REQUEST, ports: drill.ports, call: drill.ports.call };
    await expect(recover(options)).rejects.toThrow(
      fault === 'unreadable' ? 'listing unavailable' : 'could not be confirmed'
    );
    expect(drill.confirmations()).toBe(1);
    expect(drill.writes()).toBe(1);
    expect(drill.probes).toEqual([]);
    expect(w.puts).toEqual([]);
  });
}

test('rerunning an implicit rollback cannot cascade after losing both submission and confirmation', async () => {
  const provider = cloudflare([deployed(A), deployed(B), deployed(C)]);
  const options = { accountId: 'acct', workerName: 'w' };
  const interrupted: CloudflareCall = async (...args) => {
    const result = await provider.call(...args);
    if (provider.posts.length) throw new Error('provider disconnected');
    return result;
  };
  await expect(
    rollback({ ...options, call: interrupted, runAttempt: '1' })
  ).rejects.toThrow('could not be confirmed');
  const retry = { ...options, call: provider.call, runAttempt: '2' };
  await expect(rollback(retry)).rejects.toThrow('explicit Worker version');
  await expect(rollback({ ...retry, versionId: B })).rejects.toThrow(
    'already live'
  );
  expect(provider.posts).toHaveLength(1);
  await expect(rollback({ ...retry, versionId: A })).resolves.toEqual({
    from: B,
    to: A,
  });
});

for (const actor of ['recovery', 'smoke', 'canary'] as const) {
  test(`a concurrent release between ${actor} failure and rollback cannot make the failed candidate eligible again`, async () => {
    const w =
      actor === 'canary'
        ? world({ relation: 'ahead' })
        : await lostFullResponse();
    const drill = lostRollbackResponse(w, 'intervening');
    const run =
      actor === 'recovery'
        ? recover({ ...REQUEST, ports: drill.ports, call: drill.ports.call })
        : promote(drill.ports, REQUEST);
    await expect(run).rejects.toThrow('could not be confirmed');
    expect(w.posts.at(-2)?.versions[0]?.version_id).toBe(D);
    expect(w.live()).toBe(OLD_VERSION);
    const count = w.posts.length;
    await expect(promote(w.ports, REQUEST)).rejects.toThrow(
      'previously rolled back'
    );
    await expect(
      promote(w.ports, { ...REQUEST, versionId: C })
    ).rejects.toThrow('previously rolled back');
    for (const versionId of [B, D])
      await expect(
        rollback({ ...REQUEST, versionId, call: w.ports.call })
      ).rejects.toThrow('never fully deployed');
    expect(w.posts).toHaveLength(count);
    expect(w.puts).toEqual([]);
  });
}
