import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { FAULT_PROFILE_NAMES } from '@platform/sync-engine-harness/fault-profiles';
import {
  arbConvergenceCommands,
  divergentNodes,
  onlineConformance,
  runConvergenceModel,
} from '@platform/sync-engine-harness/offline-convergence-model';
import fc from 'fast-check';

const arbDevicesAndCommands = fc
  .integer({ min: 2, max: 3 })
  .chain((devices) =>
    fc.tuple(fc.constant(devices), arbConvergenceCommands(devices))
  );

const verifyOnline = onlineConformance();

for (const profile of FAULT_PROFILE_NAMES) {
  test(`devices that go offline under a ${profile} network end where always-online devices end`, async () => {
    await assertProperty(
      `offline == online: ${profile}`,
      fc.asyncProperty(
        fc.integer({ min: 1, max: 1_000_000 }),
        arbDevicesAndCommands,
        async (seed, [devices, commands]) => {
          const { outcome, writes } = await runConvergenceModel({
            profile,
            seed,
            devices,
            commands,
          });
          expect(outcome.violations).toEqual([]);
          const workload = { seed, devices, writes };
          await verifyOnline(workload);
          expect(divergentNodes(outcome, workload)).toEqual([]);
        }
      )
    );
  }, 600_000);
}

test('convergence requires all replicas, exact writes and no rejected data', () => {
  const workload = {
    seed: 1,
    devices: 2,
    writes: [
      { kind: 'append', device: 0, note: 0 },
      { kind: 'refused', device: 0 },
      { kind: 'append', device: 1, note: 0 },
    ],
  } as const;
  const server = { 'shared-0': '<phone#0><laptop#2>' };
  const phone = { 'shared-0': '<laptop#2><phone#0>' };
  expect(
    divergentNodes({ notes: { server, phone, laptop: phone } }, workload)
  ).toEqual([]);
  expect(divergentNodes({ notes: { server, phone } }, workload)).toEqual([
    'laptop',
  ]);
  for (const body of [
    '<phone#0>',
    '<phone#0><laptop#2>junk',
    '<phone#0><phone#0><laptop#2>',
    '<phone#0><laptop#2><phone#1>',
  ]) {
    const corrupted = { 'shared-0': body };
    expect(
      divergentNodes(
        { notes: { server: corrupted, phone: corrupted, laptop: corrupted } },
        workload
      )
    ).toEqual(['laptop', 'phone', 'server']);
  }
});
