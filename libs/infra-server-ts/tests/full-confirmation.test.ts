import { expect, test } from 'bun:test';
import { type PromotePorts, promote } from '@libs/infra-server-ts/promote';
import { OLD_VERSION, REQUEST, world } from './promotion-world.ts';

for (const mode of ['transient', 'persistent', 'foreign', 'deadline']) {
  test(`full promotion confirmation handles a ${mode} split without another write`, async () => {
    const w = world({ relation: 'ahead' });
    let split: unknown;
    let confirmations = 0;
    const call: PromotePorts['call'] = async (method, path, body) => {
      const result = await w.ports.call(method, path, body);
      if (method !== 'GET' || !path.endsWith('/deployments')) return result;
      if (w.posts.length === 1) split = result;
      if (w.posts.length !== 2) return result;
      confirmations++;
      if (mode === 'foreign')
        return JSON.parse(
          JSON.stringify(split).replace('canary 10%', 'foreign 10%')
        );
      return confirmations === 1 || mode === 'persistent' ? split : result;
    };
    const outcome = promote(
      {
        ...w.ports,
        call,
        remainingMs: () =>
          mode === 'deadline' && w.posts.length === 2 ? 71000 : 180000,
      },
      REQUEST
    );
    if (mode === 'transient') expect((await outcome).kind).toBe('promoted');
    else
      await expect(outcome).rejects.toThrow(
        mode === 'foreign' ? 'production moved' : 'unresolved traffic split'
      );
    expect(confirmations).toBe(
      mode === 'transient' ? 3 : mode === 'persistent' ? 2 : 1
    );
    expect(w.posts).toHaveLength(2);
  });
}

test('a transient Cloudflare GET transport failure after the full switch is retried within budget without another write (issue #3693)', async () => {
  const w = world({ relation: 'ahead' });
  const waits: number[] = [];
  let postSwitchGets = 0;
  const call: PromotePorts['call'] = async (method, path, body) => {
    if (
      method === 'GET' &&
      path.endsWith('/deployments') &&
      w.posts.length === 2 &&
      ++postSwitchGets === 1
    ) {
      throw new Error('Cloudflare GET transport failed');
    }
    return w.ports.call(method, path, body);
  };
  const outcome = await promote(
    {
      ...w.ports,
      call,
      sleep: async (ms) => {
        waits.push(ms);
      },
      remainingMs: () => 180_000,
    },
    REQUEST
  );
  expect(outcome).toEqual({ kind: 'promoted', from: OLD_VERSION });
  expect(w.posts).toHaveLength(2);
  expect(waits).toEqual([500]);
});

test('post-switch GET retries stop immediately when remaining time would eat into smoke and rollback reserves (issue #3693)', async () => {
  const w = world({ relation: 'ahead' });
  const waits: number[] = [];
  let postSwitchGets = 0;
  const call: PromotePorts['call'] = async (method, path, body) => {
    if (
      method === 'GET' &&
      path.endsWith('/deployments') &&
      w.posts.length === 2 &&
      ++postSwitchGets === 1
    ) {
      throw new Error('Cloudflare GET transport failed');
    }
    return w.ports.call(method, path, body);
  };
  await expect(
    promote(
      {
        ...w.ports,
        call,
        sleep: async (ms) => {
          waits.push(ms);
        },
        remainingMs: () => (w.posts.length === 2 ? 71_000 : 180_000),
      },
      REQUEST
    )
  ).rejects.toThrow('Cloudflare GET transport failed');
  expect(waits).toEqual([]);
  expect(postSwitchGets).toBe(1);
  expect(w.posts).toHaveLength(2);
});

test('transient Cloudflare GET transport failures during canary confirmation and schedule sync recover without extra writes (issue #3693)', async () => {
  const w = world({ relation: 'ahead', schedules: [] });
  const waits: number[] = [];
  let canaryGets = 0;
  let scheduleGets = 0;
  const call: PromotePorts['call'] = async (method, path, body) => {
    if (
      method === 'GET' &&
      path.endsWith('/deployments') &&
      w.posts.length === 1 &&
      ++canaryGets === 1
    ) {
      throw new Error('Cloudflare GET transport failed');
    }
    if (method === 'GET' && path.endsWith('/schedules') && ++scheduleGets === 1)
      throw new Error('Cloudflare GET transport failed');
    return w.ports.call(method, path, body);
  };
  const outcome = await promote(
    {
      ...w.ports,
      call,
      sleep: async (ms) => {
        waits.push(ms);
      },
      remainingMs: () => 180_000,
    },
    REQUEST
  );
  expect(outcome).toEqual({ kind: 'promoted', from: OLD_VERSION });
  expect(w.posts).toHaveLength(2);
  expect(w.puts).toHaveLength(1);
  expect(waits).toEqual([500, 500]);
});
