import type { RoomFaultProfile } from '@pkgs/room-root-harness-ts/network';
import fc from 'fast-check';

export type NetworkWindow = {
  readonly faults: RoomFaultProfile;
  readonly hold: boolean;
};

export const DELIVERY_WINDOW: fc.Arbitrary<NetworkWindow> = fc.record({
  faults: fc.record({
    latencyMeanMs: fc.integer({ min: 0, max: 80 }),
    latencyJitterMs: fc.integer({ min: 0, max: 40 }),
    dropProbability: fc.constantFrom(0, 0.1, 0.3),
    duplicateProbability: fc.constantFrom(0, 0.5, 1),
    reorderProbability: fc.constantFrom(0, 1),
  }),
  hold: fc.boolean(),
});
