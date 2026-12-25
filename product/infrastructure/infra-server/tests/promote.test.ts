import { expect, test } from 'bun:test';
import { type PromotePorts, promote } from '@libs/infra-server-ts/promote';
import { recover } from '@libs/infra-server-ts/recover';
import {
  lostRollbackResponse,
  NEW_COMMIT,
  NEW_VERSION,
  OLD_COMMIT,
  OLD_VERSION,
  REQUEST,
  URLS,
  world,
} from './promotion-world.ts';

test('a newer commit runs a 10% canary comparison before switching 100% traffic', async () => {
  const w = world({ relation: 'ahead' });
  const outcome = await promote(w.ports, REQUEST);
  expect(outcome).toEqual({ kind: 'promoted', from: OLD_VERSION });
  expect(w.posts).toHaveLength(2);
  expect(w.posts[0]?.versions).toEqual([
    { version_id: OLD_VERSION, percentage: 90 },
    { version_id: NEW_VERSION, percentage: 10 },
  ]);
  expect(w.posts[0]?.annotations['workers/message']).toBe(
    `canary 10%: ${NEW_COMMIT}`
  );
  expect(w.posts[1]?.versions).toEqual([
    { version_id: NEW_VERSION, percentage: 100 },
  ]);
  expect(w.posts[1]?.annotations['workers/message']).toBe(NEW_COMMIT);
});

test('a missing or superseded rollback target blocks all exposure', async () => {
  for (const noInitialDeployment of [true, false]) {
    const w = world({ relation: 'ahead', noInitialDeployment });
    await expect(
      promote(w.ports, {
        ...REQUEST,
        previous: OLD_VERSION.replaceAll('1', '3'),
      })
    ).rejects.toThrow('verified rollback target');
    expect(w.posts).toHaveLength(0);
  }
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
  await expect(promote(w.ports, { ...REQUEST, canary: false })).rejects.toThrow(
    'live commit'
  );
  expect(w.posts).toHaveLength(0);
});

test('a failed smoke check rolls back to the previous version and fails', async () => {
  const w = world({
    relation: 'ahead',
    healthy: (version) => version !== NEW_VERSION,
  });
  await expect(promote(w.ports, { ...REQUEST, canary: false })).rejects.toThrow(
    `rolled back to ${OLD_VERSION}; recovery health checks passed`
  );
  expect(w.posts).toHaveLength(2);
  expect(w.postPaths).toEqual([
    '/accounts/acct/workers/scripts/app-prod/deployments',
    '/accounts/acct/workers/scripts/app-prod/deployments?force=true',
  ]);
  expect(w.posts[1]?.versions[0]?.version_id).toBe(OLD_VERSION);
  expect(w.posts[1]?.annotations['workers/message']).toMatch(/^rollback\b/);
  expect(w.live()).toBe(OLD_VERSION);
});

test('a canary error regression rolls back without switching to 100% traffic', async () => {
  const w = world({
    relation: 'ahead',
    healthy: (_version, versions) =>
      !versions.some((v) => v.version_id === NEW_VERSION),
  });
  await expect(promote(w.ports, REQUEST)).rejects.toThrow(
    `rolled back to ${OLD_VERSION}; recovery health checks passed`
  );
  expect(w.posts).toHaveLength(2);
  expect(w.postPaths).toEqual([
    '/accounts/acct/workers/scripts/app-prod/deployments',
    '/accounts/acct/workers/scripts/app-prod/deployments?force=true',
  ]);
  expect(w.posts[0]?.versions).toEqual([
    { version_id: OLD_VERSION, percentage: 90 },
    { version_id: NEW_VERSION, percentage: 10 },
  ]);
  expect(w.posts[1]?.annotations['workers/message']).toMatch(
    /^rollback: .* failed canary/
  );
  expect(w.live()).toBe(OLD_VERSION);
  expect(w.puts).toEqual([]);
});

test('a lost canary rollback response verifies recovery without a full switch or a repeat write', async () => {
  const w = world({ relation: 'ahead', schedules: [] });
  const drill = lostRollbackResponse(w, 'accepted');
  await expect(promote(drill.ports, REQUEST)).rejects.toThrow(
    'recovery health checks passed'
  );
  expect(w.posts).toHaveLength(2);
  expect(w.posts[0]?.versions).toHaveLength(2);
  expect(w.posts[1]?.annotations['workers/message']).toContain('failed canary');
  expect(drill.writes()).toBe(1);
  expect(drill.confirmations()).toBe(1);
  expect(drill.probes).toEqual(URLS);
  expect(w.live()).toBe(OLD_VERSION);
  expect(w.puts).toEqual([]);
});

// regression: canary-probed-the-old-version
test('the canary judges the candidate, not whichever version the split picks', async () => {
  const w = world({ relation: 'ahead' });
  const pin = `app-prod="${NEW_VERSION}"`;
  const ports: PromotePorts = {
    ...w.ports,
    probe: async (_url, _timeoutMs, headers) =>
      headers?.['Cloudflare-Workers-Version-Overrides'] !== pin,
  };
  await expect(promote(ports, REQUEST)).rejects.toThrow('failed canary');
  expect(w.live()).toBe(OLD_VERSION);
});

test('a failed canary window cannot be erased by a second measurement', async () => {
  const w = world({ relation: 'ahead' });
  let restarting = URLS.length;
  const ports: PromotePorts = {
    ...w.ports,
    probe: async (url, timeoutMs, headers) => {
      if (w.posts.length === 1 && restarting > 0) {
        restarting -= 1;
        return false;
      }
      return w.ports.probe(url, timeoutMs, headers);
    },
  };
  await expect(promote(ports, REQUEST)).rejects.toThrow('failed canary');
  expect(w.live()).toBe(OLD_VERSION);
  expect(w.posts).toHaveLength(2);
});

test('a canary latency regression triggers automatic rollback', async () => {
  const w = world({
    relation: 'ahead',
    probeLatencyMs: (versions) =>
      versions.some((v) => v.version_id === NEW_VERSION) ? 2000 : 50,
  });
  await expect(promote(w.ports, REQUEST)).rejects.toThrow('failed canary');
  expect(w.posts).toHaveLength(2);
  expect(
    w.posts[1]?.annotations['workers/message']?.length
  ).toBeLessThanOrEqual(120);
  expect(w.live()).toBe(OLD_VERSION);
});

test('malformed identifiers deploy nothing', async () => {
  const w = world({ relation: 'ahead' });
  await expect(
    promote(w.ports, { ...REQUEST, versionId: 'latest' })
  ).rejects.toThrow('not a Worker version id');
  await expect(
    promote(w.ports, { ...REQUEST, commit: 'main' })
  ).rejects.toThrow('not a commit SHA');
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

test('a changed cron schedule is applied exactly once after the switch is verified', async () => {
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

test('a rolled-back promotion never touches the schedule', async () => {
  const w = world({
    relation: 'ahead',
    healthy: (_version, versions) =>
      !versions.some((v) => v.version_id === NEW_VERSION),
    schedules: [],
  });
  await expect(promote(w.ports, REQUEST)).rejects.toThrow('rolled back');
  expect(w.puts).toEqual([]);
});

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
  expect(w.posts).toHaveLength(2);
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
        if (method === 'POST' && ++writes === 2) {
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
    expect(writes).toBe(2);
  }
});

test('missing or invalid monitoring evidence stops rollout before any exposure', async () => {
  const w = world({ relation: 'ahead', healthy: () => false });
  await expect(promote(w.ports, REQUEST)).rejects.toThrow('healthy baseline');
  await expect(
    promote(w.ports, { ...REQUEST, healthUrls: [] })
  ).rejects.toThrow('No health probes');
  await expect(
    promote(w.ports, {
      ...REQUEST,
      canary: { ...REQUEST.canary, baselineSamples: 0 },
    })
  ).rejects.toThrow('non-empty probe window');
  expect(w.posts).toHaveLength(0);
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

test('a substituted Worker or wrong commit is never exposed', async () => {
  for (const version of [
    {
      id: OLD_VERSION,
      annotations: {
        'workers/message': `${NEW_COMMIT} sha256:${REQUEST.artifact}`,
      },
    },
    {
      id: NEW_VERSION,
      annotations: {
        'workers/message': `${NEW_COMMIT} sha256:${'c'.repeat(64)}`,
      },
    },
    { id: NEW_VERSION, annotations: { 'workers/message': NEW_COMMIT } },
    {
      id: NEW_VERSION,
      annotations: {
        'workers/message': `${OLD_COMMIT} sha256:${REQUEST.artifact}`,
      },
    },
  ]) {
    const w = world({ relation: 'ahead' });
    const ports: PromotePorts = {
      ...w.ports,
      call: async (method, path, body) =>
        path.includes('/versions/')
          ? version
          : w.ports.call(method, path, body),
    };
    await expect(promote(ports, REQUEST)).rejects.toThrow('candidate commit');
    expect(w.posts).toHaveLength(0);
  }
});

test('a failed canary cannot be promoted again from the same artifact', async () => {
  const w = world({
    relation: 'ahead',
    healthy: (_version, versions) => versions.length === 1,
  });
  await expect(promote(w.ports, REQUEST)).rejects.toThrow('failed canary');
  await expect(promote(w.ports, REQUEST)).rejects.toThrow(
    'previously rolled back'
  );
  await expect(
    promote(w.ports, {
      ...REQUEST,
      versionId: NEW_VERSION.replaceAll('2', '3'),
    })
  ).rejects.toThrow('previously rolled back');
  expect(w.live()).toBe(OLD_VERSION);
  expect(w.posts).toHaveLength(2);
});

test('a stale recovery cannot revert an unrelated unhealthy deployment', async () => {
  const r = recovery(false);
  await expect(
    recover({ ...r.options, versionId: OLD_VERSION })
  ).rejects.toThrow('Cannot attribute');
  await expect(recover({ ...r.options, commit: OLD_COMMIT })).rejects.toThrow(
    'Cannot attribute'
  );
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

test('a concurrent rollback during probing prevents the next promotion or forced rollback', async () => {
  for (const phase of [0, 1, 2]) {
    const w = world({ relation: 'ahead' });
    let moved = false;
    const ports: PromotePorts = {
      ...w.ports,
      probe: async () => {
        if (!moved && w.posts.length === phase) {
          moved = true;
          await w.ports.call('POST', '/deployments?force=true', {
            versions: [{ version_id: OLD_VERSION, percentage: 100 }],
            annotations: { 'workers/message': 'rollback by recovery' },
          });
        }
        return phase !== 2 || !moved;
      },
    };
    await expect(promote(ports, REQUEST)).rejects.toThrow('production moved');
    expect(w.posts).toHaveLength(phase + 1);
    expect(w.live()).toBe(OLD_VERSION);
    expect(w.puts).toEqual([]);
  }
});
