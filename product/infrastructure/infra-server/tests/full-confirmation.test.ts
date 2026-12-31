import { expect, test } from 'bun:test';
import { promote } from '@product/infra-server/promote';
import { inspect, recover } from '@product/infra-server/recover';
import { NEW_VERSION, OLD_VERSION, REQUEST, world } from './promotion-world';

test('a later healthy deployment remains live after a delayed failure', async () => {
  const w = world({ relation: 'ahead' });
  await promote(w.ports, REQUEST);
  let moved = false;
  const newer = '33333333-3333-4333-8333-333333333333';
  const ports = {
    ...w.ports,
    probe: async () => {
      if (!moved) {
        moved = true;
        await w.ports.call('POST', '/deployments', {
          versions: [{ version_id: newer, percentage: 100 }],
          annotations: { 'workers/message': 'c'.repeat(40) },
        });
      }
      return false;
    },
  };
  expect(await inspect({ ...REQUEST, ports, call: ports.call })).toBe(
    'superseded'
  );
  expect(w.live()).toBe(newer);
  expect(w.posts).toHaveLength(2);
});

test('an overlapping build rolls back to its actual predecessor', async () => {
  const w = world({
    relation: 'ahead',
    healthy: (version) => version === OLD_VERSION,
  });
  const candidate = {
    ...REQUEST,
    previous: '33333333-3333-4333-8333-333333333333',
  };
  await promote(w.ports, candidate);
  expect(w.live()).toBe(NEW_VERSION);
  const { previous: _snapshot, ...request } = candidate;
  expect(
    await recover({ ...request, ports: w.ports, call: w.ports.call })
  ).toMatchObject({ action: 'rolled-back', to: OLD_VERSION });
  expect(w.live()).toBe(OLD_VERSION);
});

test('even a broken observer cannot hold or roll back release traffic', async () => {
  const w = world({ relation: 'ahead' });
  const ports = {
    ...w.ports,
    probe: async () => {
      throw new Error('observer unavailable');
    },
  };
  await expect(promote(ports, REQUEST)).resolves.toMatchObject({
    kind: 'promoted',
  });
  expect(w.posts).toHaveLength(1);
  expect(w.live()).toBe(NEW_VERSION);
});
