import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { FaultSites } from '@platform/test-runtime-shared/fault-sites';
import fc from 'fast-check';
import {
  lightCyclesRecording,
  lightCyclesStep,
  verifyLightCyclesRecording,
} from './light-cycles-network-checks';

const seed = fc.integer({ min: 1, max: 1_000_000 });
const steps = fc.array(lightCyclesStep, { minLength: 4, maxLength: 32 });

test('a Quad arena over real rooms keeps its rules through seeded faults, and every device converges', async () => {
  await assertProperty(
    'Light Cycles Quad adverse network',
    fc.asyncProperty(seed, steps, async (runSeed, scenario) => {
      await verifyLightCyclesRecording(lightCyclesRecording(runSeed, scenario));
    })
  );
}, 120_000);

test('a recorded scenario replays to the same publications, inputs and refusals', async () => {
  await assertProperty(
    'Light Cycles Quad replay determinism',
    fc.asyncProperty(seed, steps, async (runSeed, scenario) => {
      const recording = lightCyclesRecording(runSeed, scenario);
      const first = await verifyLightCyclesRecording(recording);
      const second = await verifyLightCyclesRecording(first.scenario);
      expect(second.timeline).toEqual(first.timeline);
      expect(second.observed).toEqual(first.observed);
    }),
    { numRuns: 8 }
  );
}, 240_000);

test('a disconnected rider never rewinds from round over to running on reconnect', async () => {
  await verifyLightCyclesRecording(
    lightCyclesRecording(1, [
      { action: 'dropConnection', args: ['erin'] },
      { action: 'joinLateSpectator', args: [] },
      { action: 'steerRider', args: ['red', 'valid'] },
      { action: 'steerRider', args: ['red', 'valid'] },
      { action: 'steerRider', args: ['blue', 'valid'] },
      { action: 'steerRider', args: ['red', 'valid'] },
      { action: 'steerRider', args: ['red', 'valid'] },
      { action: 'steerRider', args: ['red', 'valid'] },
      { action: 'steerRider', args: ['black', 'valid'] },
      { action: 'holdSnapshots', args: ['alice', 300] },
      { action: 'advanceArena', args: [384] },
      { action: 'impairLink', args: ['alice', 0, 0] },
      { action: 'dropConnection', args: ['dave'] },
      { action: 'steerRider', args: ['black', 'reversed'] },
      { action: 'steerRider', args: ['white', 'valid'] },
    ])
  );
});

test('a replacement connection preserves the round clock across held snapshots', async () => {
  await verifyLightCyclesRecording(
    lightCyclesRecording(1, [
      { action: 'stallAuthority', args: [150] },
      { action: 'holdSnapshots', args: ['alice', 1200] },
      { action: 'steerRider', args: ['white', 'valid'] },
      { action: 'forgeCommand', args: ['spectator'] },
      { action: 'stallAuthority', args: [1000] },
      { action: 'steerRider', args: ['white', 'valid'] },
      { action: 'steerRider', args: ['white', 'valid'] },
      { action: 'replaceConnection', args: ['alice'] },
      { action: 'advanceArena', args: [100] },
      { action: 'stallAuthority', args: [150] },
      { action: 'holdSnapshots', args: ['alice', 300] },
      { action: 'steerRider', args: ['white', 'valid'] },
    ])
  );
});

function firedFaults({ sites }: { readonly sites?: FaultSites }) {
  return Object.entries(sites ?? {}).flatMap(([action, records]) =>
    records.filter((site) => site.fired).map(({ args }) => ({ action, args }))
  );
}

test('changing latency can move a queued frame earlier without overtaking its predecessor', async () => {
  const far = { action: 'impairLink', args: ['alice', 150, 0] };
  const near = { action: 'impairLink', args: ['alice', 80, 0] };
  const clear = { action: 'impairLink', args: ['alice', 0, 0] };
  const { timeline } = await verifyLightCyclesRecording(
    lightCyclesRecording(11, [far, near, clear])
  );
  expect(timeline.map(firedFaults)).toEqual([[far], [near], [], []]);
});

test('Quad records effects on connected peers and ignores repeated or unavailable actions', async () => {
  const drop = { action: 'dropConnection', args: ['erin'] };
  const link = { action: 'impairLink', args: ['bob', 80, 0] };
  const replace = { action: 'replaceConnection', args: ['erin'] };
  const snapshots = { action: 'holdSnapshots', args: ['erin', 300] };
  const stall = { action: 'stallAuthority', args: [400] };
  const { timeline } = await verifyLightCyclesRecording(
    lightCyclesRecording(11, [
      replace,
      snapshots,
      stall,
      link,
      link,
      drop,
      drop,
      replace,
      snapshots,
      { action: 'impairLink', args: ['erin', 80, 0] },
      { action: 'restoreConnection', args: ['erin'] },
      { action: 'joinLateSpectator', args: [] },
    ])
  );
  const initial = timeline[0]?.sites;
  for (const { action, args } of [drop, replace, link, snapshots, stall]) {
    expect(initial?.[action]).toContainEqual({ args, placement: 'initial' });
    for (const step of timeline) expect(step.sites?.[action]).toBeDefined();
  }
  const fired = timeline.map(firedFaults);
  expect(fired).toEqual([
    [replace],
    [snapshots],
    [stall],
    [link],
    [],
    [drop],
    [],
    [],
    [],
    [],
    [{ action: 'impairLink', args: ['erin', 80, 0] }],
    [],
    [],
  ]);
  const offline = timeline[6]?.sites;
  for (const { action } of [drop, replace, link, snapshots])
    expect(offline?.[action]?.some(({ args }) => args[0] === 'erin')).toBe(
      false
    );
  expect(timeline[11]?.sites?.['dropConnection']).toContainEqual({
    args: ['frank'],
    placement: 'after',
  });
});
