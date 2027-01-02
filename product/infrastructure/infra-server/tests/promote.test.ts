import { expect, test } from 'bun:test';
import {
  type PromotePorts,
  promote,
  refusedCandidate,
} from '@product/infra-server/promote';
import { exerciseRecovery as recover } from './promotion-world';
import {
  NEW_COMMIT,
  NEW_VERSION,
  OLD_COMMIT,
  OLD_VERSION,
  REQUEST,
  URLS,
  world,
} from './promotion-world.ts';

test('overlapping builds switch directly from the actual predecessor without probes', async () => {
  const w = world({ relation: 'ahead' });
  const candidate = { ...REQUEST, previous: OLD_VERSION.replaceAll('1', '3') };
  let probes = 0;
  const ports = {
    ...w.ports,
    probe: async () => {
      probes++;
      return false;
    },
  };
  expect(await promote(ports, candidate)).toEqual({
    kind: 'promoted',
    from: OLD_VERSION,
  });
  expect(probes).toBe(0);
  expect(w.posts).toHaveLength(1);
  expect(w.posts[0]?.versions).toEqual([
    { version_id: NEW_VERSION, percentage: 100 },
  ]);
  expect(w.posts[0]?.annotations['workers/message']).toBe(NEW_COMMIT);
});

test('an older or identical commit changes nothing', async () => {
  for (const relation of ['behind', 'identical'] as const) {
    const w = world({ relation });
    const outcome = await promote(w.ports, REQUEST);
    expect(outcome.kind).toBe('skipped');
    expect(w.posts).toHaveLength(0);
    expect(w.live()).toBe(OLD_VERSION);
  }
});

test('a diverged or unordered candidate deploys nothing and fails', async () => {
  const diverged = world({ relation: 'diverged' });
  await expect(promote(diverged.ports, REQUEST)).rejects.toThrow('diverged');
  expect(diverged.posts).toHaveLength(0);
});

test('production moving between the decision and the switch deploys nothing', async () => {
  const w = world({ relation: 'ahead', moveAfterFirstRead: true });
  await expect(promote(w.ports, REQUEST)).rejects.toThrow('production moved');
  expect(w.posts).toHaveLength(0);
});

test('a candidate that is already live is a no-op', async () => {
  const w = world({ relation: 'ahead' });
  const outcome = await promote(w.ports, {
    ...REQUEST,
    versionId: OLD_VERSION,
    commit: OLD_COMMIT,
  });
  expect(outcome).toEqual({ kind: 'skipped', reason: 'already live' });
  expect(w.posts).toHaveLength(0);
});

test('a live version with no recorded commit cannot be ordered as a first release', async () => {
  const w = world({ relation: 'diverged', liveCommit: undefined });
  await expect(promote(w.ports, REQUEST)).rejects.toThrow('live commit');
  expect(w.posts).toHaveLength(0);
});

test('malformed identifiers deploy nothing', async () => {
  const w = world({ relation: 'ahead' });
  await expect(
    promote(w.ports, { ...REQUEST, versionId: 'latest' })
  ).rejects.toThrow('Worker version id');
  await expect(
    promote(w.ports, { ...REQUEST, commit: 'main' })
  ).rejects.toThrow('commit SHA');
  expect(w.posts).toHaveLength(0);
});

function recovery(healthy: boolean) {
  const history = [
    {
      created_on: '2026-12-01T00:00:00Z',
      versions: [{ version_id: OLD_VERSION, percentage: 100 }],
      annotations: { 'workers/message': OLD_COMMIT },
    },
    {
      created_on: '2026-12-01T00:01:00Z',
      versions: [{ version_id: NEW_VERSION, percentage: 100 }],
      annotations: { 'workers/message': NEW_COMMIT },
    },
  ];
  const posts: unknown[] = [];
  let live = NEW_VERSION;
  return {
    posts,
    options: {
      commit: NEW_COMMIT,
      versionId: NEW_VERSION,
      previous: OLD_VERSION,
      manifest: REQUEST.manifest,
      accountId: 'acct',
      workerName: 'app-prod',
      healthUrls: URLS,
      call: async (method: string, _path: string, body?: unknown) => {
        if (method === 'POST') {
          posts.push(body);
          live = OLD_VERSION;
          history.push({
            created_on: '2026-12-01T00:02:00Z',
            versions: [{ version_id: OLD_VERSION, percentage: 100 }],
            annotations: {
              'workers/message': `rollback from ${NEW_VERSION} to ${OLD_VERSION}`,
            },
          });
          return {};
        }
        return { deployments: history };
      },
      ports: {
        probe: async () => healthy || live === OLD_VERSION,
        sleep: async () => undefined,
      },
    },
  };
}

test('recovery leaves a healthy production alone', async () => {
  const r = recovery(true);
  await expect(recover(r.options)).resolves.toEqual({ action: 'none' });
  expect(r.posts).toHaveLength(0);
});

test('recovery rolls an unhealthy production back to the earlier version', async () => {
  const r = recovery(false);
  await expect(recover(r.options)).resolves.toEqual({
    action: 'rolled-back',
    from: NEW_VERSION,
    to: OLD_VERSION,
  });
  expect(r.posts).toHaveLength(1);
});

test('a changed cron schedule is applied exactly once after the switch', async () => {
  const w = world({ relation: 'ahead', schedules: ['* * * * *'] });
  await promote(w.ports, { ...REQUEST, crons: ['*/5 * * * *', '0 * * * *'] });
  expect(w.puts).toEqual([[{ cron: '*/5 * * * *' }, { cron: '0 * * * *' }]]);
});

test('an unchanged cron schedule issues no write, whatever its order', async () => {
  const w = world({ relation: 'ahead', schedules: ['0 * * * *', '* * * * *'] });
  await promote(w.ports, { ...REQUEST, crons: ['* * * * *', '0 * * * *'] });
  expect(w.puts).toEqual([]);
});

test('removing every cron clears the schedule', async () => {
  const w = world({ relation: 'ahead' });
  await promote(w.ports, { ...REQUEST, crons: [] });
  expect(w.puts).toEqual([[]]);
});

// regression: a-newer-merge-failed-the-release-before-it
test('a superseded commit leaves the schedule alone', async () => {
  const w = world({ relation: 'behind', schedules: [] });
  await promote(w.ports, REQUEST);
  expect(w.puts).toEqual([]);
});

test('re-running a promotion that is already live still converges the schedule', async () => {
  const w = world({ relation: 'ahead', schedules: [] });
  await promote(w.ports, {
    ...REQUEST,
    versionId: OLD_VERSION,
    commit: OLD_COMMIT,
  });
  expect(w.posts).toHaveLength(0);
  expect(w.puts).toEqual([[{ cron: '* * * * *' }]]);
});

// regression: promote-read-timeout-fails-release
test('a transient timeout reading production or comparing commits does not fail the release', async () => {
  const w = world({ relation: 'ahead' });
  let readFailures = 1;
  let relationFailures = 2;
  const waits: number[] = [];
  const ports: PromotePorts = {
    ...w.ports,
    call: async (method, path, body) => {
      if (method === 'GET' && readFailures > 0) {
        readFailures -= 1;
        throw new DOMException('timeout', 'TimeoutError');
      }
      return w.ports.call(method, path, body);
    },
    relation: async (live, candidate) => {
      if (relationFailures > 0) {
        relationFailures -= 1;
        throw new DOMException('timeout', 'TimeoutError');
      }
      return w.ports.relation(live, candidate);
    },
    sleep: async (ms) => {
      waits.push(ms);
    },
  };
  const outcome = await promote(ports, REQUEST);
  expect(outcome).toEqual({ kind: 'promoted', from: OLD_VERSION });
  expect(w.posts).toHaveLength(1);
  expect(waits).toEqual([500, 500, 1000]);
});

test('reads that keep failing still fail the promotion without switching traffic', async () => {
  const w = world({ relation: 'ahead' });
  let attempts = 0;
  const ports: PromotePorts = {
    ...w.ports,
    relation: async () => {
      attempts += 1;
      throw new DOMException('timeout', 'TimeoutError');
    },
  };
  await expect(promote(ports, REQUEST)).rejects.toThrow('timeout');
  expect(attempts).toBe(3);
  expect(w.posts).toHaveLength(0);
});

test('the traffic switch is never retried', async () => {
  const w = world({ relation: 'ahead' });
  let posts = 0;
  const ports: PromotePorts = {
    ...w.ports,
    call: async (method, path, body) => {
      if (method === 'POST') {
        posts += 1;
        throw new DOMException('timeout', 'TimeoutError');
      }
      return w.ports.call(method, path, body);
    },
  };
  await expect(promote(ports, REQUEST)).rejects.toThrow('timeout');
  expect(posts).toBe(1);
});

test('a timed out full switch proceeds only when the full deployment is live', async () => {
  for (const applied of [true, false]) {
    const w = world({ relation: 'ahead', schedules: [] });
    let writes = 0;
    const ports: PromotePorts = {
      ...w.ports,
      call: async (method, path, body) => {
        if (method === 'POST' && ++writes === 1) {
          if (applied) await w.ports.call(method, path, body);
          throw new DOMException('timeout', 'TimeoutError');
        }
        return w.ports.call(method, path, body);
      },
    };
    const outcome = promote(ports, REQUEST);
    if (applied) {
      expect(await outcome).toEqual({ kind: 'promoted', from: OLD_VERSION });
      expect(w.puts).toHaveLength(1);
    } else {
      await expect(outcome).rejects.toThrow('timeout');
      expect(w.puts).toHaveLength(0);
    }
    expect(writes).toBe(1);
  }
});

test('a missing deployment listing is not an empty first release', async () => {
  const w = world({ relation: 'ahead' });
  const ports: PromotePorts = {
    ...w.ports,
    call: async (method, path, body) =>
      method === 'GET' ? {} : w.ports.call(method, path, body),
  };
  await expect(promote(ports, REQUEST)).rejects.toThrow(
    'Cloudflare deployments'
  );
  expect(w.posts).toHaveLength(0);
});

test('a stale recovery cannot revert an unrelated unhealthy deployment', async () => {
  const r = recovery(false);
  await expect(
    recover({ ...r.options, versionId: OLD_VERSION })
  ).resolves.toMatchObject({ action: 'none' });
  await expect(
    recover({ ...r.options, commit: OLD_COMMIT })
  ).resolves.toMatchObject({ action: 'none' });
  expect(r.posts).toHaveLength(0);
});

test('failed recovery is reported without cascading rollback attempts', async () => {
  const r = recovery(false);
  await expect(
    recover({
      ...r.options,
      ports: { ...r.options.ports, probe: async () => false },
    })
  ).rejects.toThrow('does not answer ok');
  expect(r.posts).toHaveLength(1);
});

test('a main update during publication prevents a stale traffic switch', async () => {
  const w = world({ relation: 'ahead' });
  expect(
    await promote(
      {
        ...w.ports,
        desired: async () => false,
        now: () => Date.parse('2026-12-01T00:01:59Z'),
      },
      REQUEST
    )
  ).toEqual({ kind: 'skipped', reason: 'superseded' });
  expect(w.posts).toHaveLength(0);
});

test('merges that never pause cannot keep production from moving', async () => {
  const w = world({ relation: 'ahead' });
  expect(
    await promote(
      {
        ...w.ports,
        desired: async () => false,
        now: () => Date.parse('2026-12-01T00:02:00Z'),
      },
      REQUEST
    )
  ).toMatchObject({ kind: 'promoted' });
  expect(w.posts).toHaveLength(1);
});

test('fresh provider IDs cannot replay an abandoned source or exact artifact', async () => {
  const history = [
    {
      created_on: '2026-01-01T00:00:00Z',
      versions: [{ version_id: NEW_VERSION, percentage: 100 }],
      annotations: { 'workers/message': NEW_COMMIT },
    },
    {
      created_on: '2026-01-01T00:01:00Z',
      versions: [{ version_id: OLD_VERSION, percentage: 100 }],
      annotations: {
        'workers/message': `rollback from ${NEW_VERSION} to ${OLD_VERSION}`,
      },
    },
  ];
  const upload = {
    ...REQUEST,
    versionId: '33333333-3333-4333-8333-333333333333',
  };
  const version = async () => ({
    annotations: {
      'workers/message': NEW_COMMIT + ' sha256:' + REQUEST.artifact,
    },
  });
  expect(await refusedCandidate(history, upload, version)).toBe(true);
  const replay = { ...upload, commit: 'c'.repeat(40) };
  expect(await refusedCandidate(history, replay, version)).toBe(true);
  expect(
    await refusedCandidate(
      history,
      { ...replay, artifact: 'f'.repeat(64) },
      version
    )
  ).toBe(false);
});
