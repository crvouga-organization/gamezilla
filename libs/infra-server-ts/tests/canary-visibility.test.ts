import { expect, test } from 'bun:test';
import { type PromotePorts, promote } from '@libs/infra-server-ts/promote';
import { CANARY_VISIBILITY_DELAYS_MS } from '@libs/infra-server-ts/release-health';
import { REQUEST, world } from './promotion-world.ts';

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
