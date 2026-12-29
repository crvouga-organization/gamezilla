import { describe, expect, it } from 'bun:test';
import { deployVersion } from '../src/reconcile-world';
import type { World } from '../src/reconcile-world-model';

function fakeWorld(reconciled: readonly number[]): World {
  return {
    reconciled: new Set(reconciled),
    deployed: new Set<number>(),
    outcome: null,
  } as unknown as World;
}

describe('deployVersion', () => {
  it('rejects deploying a version that has not been reconciled (issue 4147)', () => {
    const world = fakeWorld([0]);
    expect(deployVersion(world, 1)).toBe(false);
    expect([...world.deployed]).toEqual([]);
  });

  it('deploys a reconciled version', () => {
    const world = fakeWorld([0, 1]);
    expect(deployVersion(world, 1)).toBe(true);
    expect([...world.deployed]).toEqual([1]);
  });

  it('is a no-op for an already deployed version', () => {
    const world = fakeWorld([0]);
    expect(deployVersion(world, 0)).toBe(true);
    expect(deployVersion(world, 0)).toBe(false);
    expect([...world.deployed]).toEqual([0]);
  });
});
