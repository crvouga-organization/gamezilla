import { expect, test } from 'bun:test';
import {
  absentRiders,
  devicesStayValid,
} from '@libs/light-cycles-harness-ts/light-cycles-network-properties';
import {
  checkDevicesConverge,
  LIGHT_CYCLES_NETWORK_TARGET,
} from '@libs/light-cycles-harness-ts/light-cycles-network-system';
import {
  createLightCyclesWorld,
  type LightCyclesWorld,
} from '@libs/light-cycles-harness-ts/light-cycles-network-world';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { BrokenContract } from '@pkgs/deterministic-scenario-shared-ts/broken-contract';
import { describeFailure } from '@pkgs/deterministic-scenario-shared-ts/failure';
import { roomVirtual } from '@pkgs/room-root-harness-ts/boot';

const CHECK_SITE = {
  phase: 'steps',
  step: 1,
  action: 'advanceArena',
  virtualMs: 1_000,
} as const;

async function withWorld(
  run: (world: LightCyclesWorld) => Promise<void> | void
): Promise<void> {
  const session = await roomVirtual().open(1);
  try {
    const world = await createLightCyclesWorld(session);
    await run(world);
  } finally {
    await session.dispose();
  }
}

async function captureFailure(invariant: string, check: () => unknown) {
  let caught: unknown = null;
  try {
    await check();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(BrokenContract);
  return describeFailure({
    family: LIGHT_CYCLES_NETWORK_TARGET.id,
    kind: 'invariant',
    invariant,
    error: caught,
    site: CHECK_SITE,
  });
}

test('absent-riders produces one fingerprint regardless of which or how many riders stalled', async () => {
  await withWorld(async (world) => {
    const now = world.session.ports.clock.now();
    const stalled = (seat: 'white' | 'blue' | 'red') => ({
      seat,
      leftAtMs: now - 5_000,
      tickBefore: 100,
      tickBeforeAtMs: now - 5_000,
      returnedAtMs: null,
    });
    const action = { name: 'advanceArena', args: [] };

    world.absences.splice(0, world.absences.length, stalled('white'));
    const one = await captureFailure('absent-riders', () =>
      absentRiders.check(world, undefined, action)
    );

    world.absences.splice(
      0,
      world.absences.length,
      stalled('blue'),
      stalled('red')
    );
    const two = await captureFailure('absent-riders', () =>
      absentRiders.check(world, undefined, action)
    );

    expect(one.fingerprint).toBe(two.fingerprint);
    expect(one.message).toContain('white');
    expect(two.message).toContain('blue');
    expect(two.message).toContain('red');
  });
});

test('devices-converge produces one fingerprint regardless of which or how many peers lagged', async () => {
  await withWorld(async (world) => {
    const alice = present(world.peers.get('alice'), 'alice peer');
    const bob = present(world.peers.get('bob'), 'bob peer');
    const carol = present(world.peers.get('carol'), 'carol peer');

    alice.dropped = true;
    const one = await captureFailure('devices-converge', () =>
      checkDevicesConverge(world)
    );

    alice.dropped = false;
    bob.dropped = true;
    carol.dropped = true;
    const two = await captureFailure('devices-converge', () =>
      checkDevicesConverge(world)
    );

    expect(one.fingerprint).toBe(two.fingerprint);
    expect(one.message).toContain('alice');
    expect(two.message).toContain('bob');
    expect(two.message).toContain('carol');
  });
});

test('devices-stay-valid produces one fingerprint regardless of which peers reported the same error', async () => {
  await withWorld(async (world) => {
    const action = { name: 'advanceArena', args: [] };

    world.errors.splice(
      0,
      world.errors.length,
      'alice presented an invalid arena'
    );
    const one = await captureFailure('devices-stay-valid', () =>
      devicesStayValid.check(world, undefined, action)
    );

    world.errors.splice(
      0,
      world.errors.length,
      'bob presented an invalid arena',
      'erin presented an invalid arena'
    );
    const two = await captureFailure('devices-stay-valid', () =>
      devicesStayValid.check(world, undefined, action)
    );

    expect(one.fingerprint).toBe(two.fingerprint);
    expect(one.message).toContain('alice');
    expect(two.message).toContain('bob');
    expect(two.message).toContain('erin');
  });
});
