import { expect, test } from 'bun:test';
import { sha256 } from '@product/infra-server/cloudflare-wire';
import { promote } from '@product/infra-server/promote';
import { inspect } from '@product/infra-server/recover';
import { MANIFEST_PATH } from '@product/infra-server/release-health';
import { healthy } from '@product/infra-server/rollback';
import { exerciseRecovery as recover } from './promotion-world';
import { REQUEST, world } from './promotion-world.ts';

const releaseManifest = (commit: string) =>
  JSON.stringify({
    schemaVersion: 1,
    scope: 'release',
    commit,
    algorithm: 'sha256',
    files: [],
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

function fullSwitchPropagation(
  respond: (elapsedMs: number, init: RequestInit) => Response
) {
  const w = world({ relation: 'ahead' });
  let clock = 0;
  let fullAt: number | undefined;
  const sleep = async (ms: number) => {
    clock += ms;
  };
  const ports: typeof w.ports = {
    ...w.ports,
    sleep,
    probe: async (url, timeoutMs, headers) => {
      if (w.posts.length === 1 && fullAt === undefined) fullAt = clock;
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
  const options = { ...REQUEST, manifest, ports, call: ports.call };
  return {
    w,
    run: async () => {
      await promote(ports, REQUEST);
      return inspect(options);
    },
    rollback: () => recover(options),
  };
}

// regression: canary-judged-before-version-propagated
test('full traffic smoke check waits through 24 seconds of stale manifests on fresh connections', async () => {
  const connections: (string | null)[] = [];
  const { w, run } = fullSwitchPropagation((elapsed, init) => {
    connections.push(new Headers(init.headers).get('connection'));
    return new Response(
      releaseManifest(elapsed < 24_000 ? 'c'.repeat(40) : REQUEST.commit)
    );
  });
  expect(await run()).toBe('healthy');
  expect(w.posts).toHaveLength(1);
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
    const { w, run, rollback } = fullSwitchPropagation(response);
    expect(await run()).toBe('unhealthy');
    await expect(rollback()).resolves.toMatchObject({ action: 'rolled-back' });
    expect(w.posts).toHaveLength(2);
    expect(w.live()).toBe(REQUEST.previous);
  });
}

// regression: canary-split-read-before-write-visible
test('observing an older deployment after the switch never triggers a rollback', async () => {
  const w = world({ relation: 'ahead', healthy: () => false });
  const stale = await w.ports.call('GET', '/deployments');
  await promote(w.ports, REQUEST);
  expect(
    await inspect({ ...REQUEST, ports: w.ports, call: async () => stale })
  ).toBe('superseded');
  expect(w.posts).toHaveLength(1);
});
