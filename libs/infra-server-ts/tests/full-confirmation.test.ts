import { expect, test } from 'bun:test';
import { type PromotePorts, promote } from '@libs/infra-server-ts/promote';
import { REQUEST, world } from './promotion-world.ts';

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
