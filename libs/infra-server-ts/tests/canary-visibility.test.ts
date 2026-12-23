import { expect, test } from 'bun:test';
import { DEFAULT_CANARY_POLICY } from '@libs/infra-server-ts/canary';
import { sha256 } from '@libs/infra-server-ts/cloudflare-wire';
import { type PromotePorts, promote } from '@libs/infra-server-ts/promote';
import {
  CANARY_VISIBILITY_DELAYS_MS,
  MANIFEST_PATH,
} from '@libs/infra-server-ts/release-health';
import { healthy } from '@libs/infra-server-ts/rollback';
import { OLD_VERSION, REQUEST, world } from './promotion-world.ts';

for (const mode of ['transient', 'persistent', 'foreign', 'deadline']) {
  // regression: canary-split-read-before-write-visible
  test(`a ${mode} stale read after the canary split is handled without another write`, async () => {
    const w = world({ relation: 'ahead' });
    let before: unknown;
    let reads = 0;
    const call: PromotePorts['call'] = async (method, path, body) => {
      const result = await w.ports.call(method, path, body);
      if (method !== 'GET' || !path.endsWith('/deployments')) return result;
      if (w.posts.length === 0) before = result;
      if (w.posts.length !== 1) return result;
      reads++;
      if (mode === 'foreign')
        return JSON.parse(
          JSON.stringify(result).replace('canary 10%', 'foreign 10%')
        );
      const staleReads =
        mode === 'transient' ? CANARY_VISIBILITY_DELAYS_MS.length : Infinity;
      return reads <= staleReads ? before : result;
    };
    const outcome = promote(
      {
        ...w.ports,
        call,
        remainingMs: () =>
          mode === 'deadline' && w.posts.length === 1 ? 1000 : 180000,
      },
      REQUEST
    );
    if (mode === 'transient') expect((await outcome).kind).toBe('promoted');
    else
      await expect(outcome).rejects.toThrow(
        'Production moved during the canary'
      );
    expect(reads).toBe(
      mode === 'transient'
        ? CANARY_VISIBILITY_DELAYS_MS.length + 2
        : mode === 'persistent'
          ? CANARY_VISIBILITY_DELAYS_MS.length + 1
          : 1
    );
    expect(w.posts).toHaveLength(mode === 'transient' ? 2 : 1);
  });
}

const releaseManifest = (commit: string) =>
  JSON.stringify({
    schemaVersion: 1,
    scope: 'release',
    commit,
    algorithm: 'sha256',
    files: [],
  });

function propagation(
  respond: (elapsedMs: number) => Response,
  canary = DEFAULT_CANARY_POLICY
) {
  const w = world({ relation: 'ahead' });
  let clock = 0;
  let splitAt = 0;
  const sleep = async (ms: number) => {
    clock += ms;
  };
  const ports: PromotePorts = {
    ...w.ports,
    sleep,
    now: () => clock,
    probe: async (url, timeoutMs, headers) => {
      if (w.posts.length === 0) splitAt = clock;
      if (!headers || !url.includes(MANIFEST_PATH)) return true;
      return healthy(url, timeoutMs, headers, {
        send: async () => respond(clock - splitAt),
        report: () => undefined,
        now: () => clock,
        sleep,
      });
    },
  };
  const manifest = sha256(releaseManifest(REQUEST.commit));
  return { w, run: () => promote(ports, { ...REQUEST, manifest, canary }) };
}

// regression: canary-judged-before-version-propagated
test('a version that takes 14 seconds to propagate is judged after it arrives', async () => {
  const { w, run } = propagation(
    (elapsed) =>
      new Response(
        releaseManifest(elapsed < 14_000 ? 'c'.repeat(40) : REQUEST.commit)
      )
  );
  expect((await run()).kind).toBe('promoted');
  expect(w.posts).toHaveLength(2);
});

// regression: canary-judged-before-version-propagated
test('a version that takes 24 seconds to propagate is judged after it arrives', async () => {
  const { w, run } = propagation(
    (elapsed) =>
      new Response(
        releaseManifest(elapsed < 24_000 ? 'c'.repeat(40) : REQUEST.commit)
      )
  );
  expect((await run()).kind).toBe('promoted');
  expect(w.posts).toHaveLength(2);
});

// regression: canary-judged-before-version-propagated
test('a version that takes 30 seconds to propagate is judged after it arrives', async () => {
  const { w, run } = propagation(
    (elapsed) =>
      new Response(
        releaseManifest(elapsed < 30_000 ? 'c'.repeat(40) : REQUEST.commit)
      )
  );
  expect((await run()).kind).toBe('promoted');
  expect(w.posts).toHaveLength(2);
});

test('every retry for a new version opens its own connection', async () => {
  const connections: (string | null)[] = [];
  let clock = 0;
  const reached = await healthy(
    `https://www.example.test${MANIFEST_PATH}?sha256=${sha256(releaseManifest(REQUEST.commit))}`,
    10_000,
    { 'Cloudflare-Workers-Version-Overrides': 'worker="version"' },
    {
      send: async (_url, init) => {
        connections.push(new Headers(init.headers).get('connection'));
        return new Response(
          releaseManifest(
            connections.length < 3 ? 'c'.repeat(40) : REQUEST.commit
          )
        );
      },
      report: () => undefined,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    }
  );
  expect(reached).toBe(true);
  expect(connections).toEqual(['close', 'close', 'close']);
});

for (const [fault, response] of [
  [
    'keeps serving the old release',
    () => new Response(releaseManifest('c'.repeat(40))),
  ],
  ['answers with an error', () => new Response('', { status: 500 })],
] as const) {
  test(`a candidate that ${fault} is rolled back before any full switch`, async () => {
    const { w, run } = propagation(response);
    await expect(run()).rejects.toThrow('failed canary');
    expect(w.posts).toHaveLength(2);
    expect(w.live()).toBe(REQUEST.previous);
  });
}

function canaryLatencyWorld(options: {
  readonly readyLatencyMs: (inCanary: boolean, round: number) => number;
  readonly staleAttemptsForManifestCall: (manifestCall: number) => number;
}) {
  const w = world({ relation: 'ahead' });
  let clock = 0;
  let manifestCall = 0;
  let canaryReadyCalls = 0;
  const sleep = async (ms: number) => {
    clock += ms;
  };
  const ports: PromotePorts = {
    ...w.ports,
    sleep,
    now: () => clock,
    probe: async (url, timeoutMs, headers) => {
      const inCanary = w.posts.length === 1;
      if (url.includes(MANIFEST_PATH)) {
        const currentCall = ++manifestCall;
        let attempt = 0;
        const staleCount = options.staleAttemptsForManifestCall(currentCall);
        return healthy(url, timeoutMs, headers, {
          send: async () => {
            await Promise.resolve();
            const isStale = attempt++ < staleCount;
            return new Response(
              releaseManifest(isStale ? 'c'.repeat(40) : REQUEST.commit)
            );
          },
          report: () => undefined,
          now: () => clock,
          sleep,
        });
      }
      const started = clock;
      await Promise.resolve();
      const round = inCanary ? Math.floor(canaryReadyCalls++ / 2) : 0;
      const elapsed = options.readyLatencyMs(inCanary, round);
      clock = Math.max(clock, started + elapsed);
      return true;
    },
  };
  const manifest = sha256(releaseManifest(REQUEST.commit));
  return {
    w,
    run: () =>
      promote(ports, { ...REQUEST, manifest, canary: DEFAULT_CANARY_POLICY }),
  };
}

// regression: canary-manifest-retry-sleep-fails-latency
test('manifest propagation retry sleeps do not trip canary latency regression while ready slowdowns and stale manifests still roll back (issue #3678)', async () => {
  const retried = canaryLatencyWorld({
    readyLatencyMs: () => 190,
    // manifestCall 1 = initial reachability, 2 = warmup, 3 & 4 = measured rounds 1 & 2 (2 stale -> 400+800ms sleep)
    staleAttemptsForManifestCall: (call) => (call === 3 || call === 4 ? 2 : 0),
  });
  await expect(retried.run()).resolves.toEqual({
    kind: 'promoted',
    from: OLD_VERSION,
  });
  expect(retried.w.posts).toHaveLength(2);

  const slowReady = canaryLatencyWorld({
    readyLatencyMs: (inCanary, round) =>
      inCanary && (round === 1 || round === 2) ? 1400 : 190,
    staleAttemptsForManifestCall: () => 0,
  });
  await expect(slowReady.run()).rejects.toThrow('failed canary (p95 latency');
  expect(slowReady.w.live()).toBe(OLD_VERSION);

  const persistentStale = canaryLatencyWorld({
    readyLatencyMs: () => 190,
    staleAttemptsForManifestCall: (call) => (call === 3 ? Infinity : 0),
  });
  await expect(persistentStale.run()).rejects.toThrow('failed canary');
  expect(persistentStale.w.live()).toBe(OLD_VERSION);
});

function fullSwitchPropagation(
  respond: (elapsedMs: number, init: RequestInit) => Response
) {
  const w = world({ relation: 'ahead' });
  let clock = 0;
  let fullAt: number | undefined;
  const sleep = async (ms: number) => {
    clock += ms;
  };
  const ports: PromotePorts = {
    ...w.ports,
    sleep,
    now: () => clock,
    probe: async (url, timeoutMs, headers) => {
      if (w.posts.length === 2 && fullAt === undefined) fullAt = clock;
      if (headers || !url.includes(MANIFEST_PATH)) return true;
      return healthy(url, timeoutMs, headers, {
        send: async (_url, init) => {
          clock += 100;
          return respond(clock - (fullAt ?? clock), init);
        },
        report: () => undefined,
        now: () => clock,
        sleep,
      });
    },
  };
  const manifest = sha256(releaseManifest(REQUEST.commit));
  return { w, run: () => promote(ports, { ...REQUEST, manifest }) };
}

test('full traffic smoke check waits through 24 seconds of stale manifests on fresh connections', async () => {
  const connections: (string | null)[] = [];
  const { w, run } = fullSwitchPropagation((elapsed, init) => {
    connections.push(new Headers(init.headers).get('connection'));
    return new Response(
      releaseManifest(elapsed < 24_000 ? 'c'.repeat(40) : REQUEST.commit)
    );
  });
  expect((await run()).kind).toBe('promoted');
  expect(w.posts).toHaveLength(2);
  expect(connections.length).toBeGreaterThan(5);
  expect(connections.every((value) => value === 'close')).toBe(true);
});

for (const [fault, response] of [
  [
    'keeps serving the old release',
    () => new Response(releaseManifest('c'.repeat(40))),
  ],
  ['answers with an error', () => new Response('', { status: 500 })],
] as const) {
  test(`full traffic smoke check still rolls back when production ${fault}`, async () => {
    const { w, run } = fullSwitchPropagation(response);
    await expect(run()).rejects.toThrow('failed its smoke check');
    expect(w.posts).toHaveLength(3);
    expect(w.live()).toBe(REQUEST.previous);
  });
}

function canaryLatencyWorld(options: {
  readonly readyLatencyMs: (inCanary: boolean, round: number) => number;
  readonly staleAttemptsForManifestCall: (manifestCall: number) => number;
}) {
  const w = world({ relation: 'ahead' });
  let clock = 0;
  let manifestCall = 0;
  let canaryReadyCalls = 0;
  const sleep = async (ms: number) => {
    clock += ms;
  };
  const ports: PromotePorts = {
    ...w.ports,
    sleep,
    now: () => clock,
    probe: async (url, timeoutMs, headers) => {
      const inCanary = w.posts.length === 1;
      if (url.includes(MANIFEST_PATH)) {
        const currentCall = ++manifestCall;
        let attempt = 0;
        const staleCount = options.staleAttemptsForManifestCall(currentCall);
        return healthy(url, timeoutMs, headers, {
          send: async () => {
            await Promise.resolve();
            const isStale = attempt++ < staleCount;
            return new Response(
              releaseManifest(isStale ? 'c'.repeat(40) : REQUEST.commit)
            );
          },
          report: () => undefined,
          now: () => clock,
          sleep,
        });
      }
      const started = clock;
      await Promise.resolve();
      const round = inCanary ? Math.floor(canaryReadyCalls++ / 2) : 0;
      const elapsed = options.readyLatencyMs(inCanary, round);
      clock = Math.max(clock, started + elapsed);
      return true;
    },
  };
  const manifest = sha256(releaseManifest(REQUEST.commit));
  return {
    w,
    run: () =>
      promote(ports, { ...REQUEST, manifest, canary: DEFAULT_CANARY_POLICY }),
  };
}

// regression: canary-manifest-retry-sleep-fails-latency
test('manifest propagation retry sleeps do not trip canary latency regression while ready slowdowns and stale manifests still roll back (issue #3678)', async () => {
  const retried = canaryLatencyWorld({
    readyLatencyMs: () => 190,
    // manifestCall 1 = initial reachability, 2 = warmup, 3 & 4 = measured rounds 1 & 2 (2 stale -> 400+800ms sleep)
    staleAttemptsForManifestCall: (call) => (call === 3 || call === 4 ? 2 : 0),
  });
  await expect(retried.run()).resolves.toEqual({
    kind: 'promoted',
    from: OLD_VERSION,
  });
  expect(retried.w.posts).toHaveLength(2);

  const slowReady = canaryLatencyWorld({
    readyLatencyMs: (inCanary, round) =>
      inCanary && (round === 1 || round === 2) ? 1400 : 190,
    staleAttemptsForManifestCall: () => 0,
  });
  await expect(slowReady.run()).rejects.toThrow('failed canary (p95 latency');
  expect(slowReady.w.live()).toBe(OLD_VERSION);

  const persistentStale = canaryLatencyWorld({
    readyLatencyMs: () => 190,
    staleAttemptsForManifestCall: (call) => (call === 3 ? Infinity : 0),
  });
  await expect(persistentStale.run()).rejects.toThrow('failed canary');
  expect(persistentStale.w.live()).toBe(OLD_VERSION);
});
