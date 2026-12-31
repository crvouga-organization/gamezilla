import { expect, test } from 'bun:test';
import { reconcileSchedules } from '../scripts/promote';
import { changedPaths, mobileInputs } from '../scripts/reconcile-delivery';
import {
  decision,
  mobileCommit,
  productionState,
} from '../src/production-state';
import { affectsWebDeployment } from '../src/release-inputs';

function deploy(day: number, name: string, version = name) {
  return {
    created_on: '2026-01-0' + String(day) + 'T00:00:00Z',
    annotations: {
      'workers/message': name.length === 1 ? name.repeat(40) : name,
    },
    versions: [{ version_id: version, percentage: 100 }],
  };
}
const a = deploy(1, 'a');
const b = deploy(2, 'b');
const rollback = deploy(3, 'rollback', 'a');
test('reconstruct traffic without Actions, retain containment through skipped and unrelated merges', () => {
  const state = productionState([b, rollback, a]);
  expect(state).toMatchObject({
    live: 'a'.repeat(40),
    observed: 'b'.repeat(40),
    contained: true,
  });
  expect(
    decision(
      state,
      ['docs/README.md', 'apps/client/android/icon.png'],
      affectsWebDeployment
    )
  ).toBe('contained');
  expect(
    decision(
      state,
      ['apps/api/src/route.ts', 'docs/README.md'],
      affectsWebDeployment
    )
  ).toBe('publish');
  expect(
    decision(
      productionState([rollback, b, a, deploy(4, 'c')]),
      [],
      affectsWebDeployment
    )
  ).toBe('current');
});
test('unknown traffic never triggers blind recovery', () => {
  expect(() => productionState([rollback, b])).toThrow();
  expect(() => productionState([a, deploy(4, 'foreign')])).toThrow();
  expect(() => productionState([{ ...a, versions: [] }])).toThrow();
});
test('a mobile change survives a later server-only merge and version identity is lane-specific', () => {
  const version = '1.0.0+' + 'b'.repeat(40);
  expect(mobileCommit('1.0.0', { version })).toBe('b'.repeat(40));
  expect(() => mobileCommit('1.0.1', { version })).toThrow();
  const state = productionState([a]);
  const mobile = mobileInputs();
  expect(decision(state, ['apps/api/src/route.ts'], mobile)).toBe('current');
  expect(
    decision(
      state,
      ['apps/client/src/home.ts', 'apps/api/src/route.ts'],
      mobile
    )
  ).toBe('publish');
  expect(
    decision(state, ['product/play/game-session-shared/src/a.ts'], mobile)
  ).toBe('publish');
});

test('an unchanged production commit generates no empty path or dispatch', () => {
  const paths = changedPaths('HEAD', 'HEAD');
  expect(paths).toEqual([]);
  expect(decision(productionState([a]), paths, affectsWebDeployment)).toBe(
    'current'
  );
});

test('a lost schedule write converges without redeploying or writing over a rollback', async () => {
  const writes: unknown[] = [];
  const repair = (live: typeof a) =>
    reconcileSchedules(
      async (method, path, body) => {
        if (method === 'PUT') writes.push(body);
        else if (path.endsWith('/deployments')) return { deployments: [live] };
        return { schedules: [] };
      },
      '/worker',
      ['* * * * *'],
      { ...b, created_on: new Date(b.created_on).toISOString() }
    );
  await repair(b);
  expect(writes).toEqual([[{ cron: '* * * * *' }]]);
  await expect(repair(rollback)).rejects.toThrow();
  expect(writes).toHaveLength(1);
});
