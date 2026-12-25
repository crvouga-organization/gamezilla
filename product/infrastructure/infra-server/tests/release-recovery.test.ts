import { expect, test } from 'bun:test';
import { recover } from '@libs/infra-server-ts/recover';
import { NEW_VERSION, OLD_VERSION, REQUEST } from './promotion-world.ts';

test('healthy probes cannot clear an empty history or an unattributed traffic split', async () => {
  const split = {
    created_on: '2026-12-01T00:01:00Z',
    versions: [
      { version_id: OLD_VERSION, percentage: 90 },
      { version_id: NEW_VERSION, percentage: 10 },
    ],
    annotations: { 'workers/message': 'manual split' },
  };
  for (const deployments of [[], [split]]) {
    await expect(
      recover({
        ...REQUEST,
        ports: { probe: async () => true, sleep: async () => undefined },
        call: async (method) => {
          if (method !== 'GET') throw new Error('unexpected write');
          return { deployments };
        },
      })
    ).rejects.toThrow('Cannot establish production traffic');
  }
});
