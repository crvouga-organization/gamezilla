import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { FaultProfileName } from '@platform/sync-engine-harness/fault-profiles';
import {
  longOfflineCommands,
  runLongOfflineModel,
} from '@platform/sync-engine-harness/long-offline-model';
import {
  divergentNodes,
  onlineConformance,
} from '@platform/sync-engine-harness/offline-convergence-model';
import fc from 'fast-check';

const arbDevicesAndCommands = fc
  .integer({ min: 2, max: 3 })
  .chain((devices) =>
    fc.tuple(fc.constant(devices), longOfflineCommands(devices))
  );

const PROFILES: readonly FaultProfileName[] = ['reliable', 'hostile'];

const verifyOnline = onlineConformance();

for (const profile of PROFILES) {
  test(`devices away for days to years under a ${profile} network lose nothing and end where always-online devices end`, async () => {
    await assertProperty(
      `long offline == online: ${profile}`,
      fc.asyncProperty(
        fc.integer({ min: 1, max: 1_000_000 }),
        arbDevicesAndCommands,
        async (seed, [devices, commands]) => {
          const { outcome, writes } = await runLongOfflineModel({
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
