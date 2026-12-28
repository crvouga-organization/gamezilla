import type { RoomHarnessRuntime } from '@platform/room-harness/api';
import {
  type RoomFaultProfile,
  toKernelFaults,
} from '@platform/room-harness/network';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import fc from 'fast-check';

export type NetworkWindow = {
  readonly faults: RoomFaultProfile;
  readonly hold: boolean;
};

const SLOWEST = toKernelFaults({
  latencyMeanMs: 80,
  latencyJitterMs: 40,
  dropProbability: 0,
  reorderProbability: 1,
});

export const SLOWEST_DELIVERY_MS =
  SLOWEST.latencyMeanMs + SLOWEST.latencyJitterMs + SLOWEST.reorderWindowMs;

export const DELIVERY_WINDOW: fc.Arbitrary<NetworkWindow> = fc.record({
  faults: fc.record({
    latencyMeanMs: fc.integer({ min: 0, max: SLOWEST.latencyMeanMs }),
    latencyJitterMs: fc.integer({ min: 0, max: SLOWEST.latencyJitterMs }),
    dropProbability: fc.constantFrom(0, 0.1, 0.3),
    duplicateProbability: fc.constantFrom(0, 0.5, 1),
    reorderProbability: fc.constantFrom(0, 1),
  }),
  hold: fc.boolean(),
});

const CLEAR = { latencyMeanMs: 0, latencyJitterMs: 0, dropProbability: 0 };
export const IMPAIRMENTS: readonly NetworkWindow[] = [
  { faults: CLEAR, hold: true },
  { faults: { ...CLEAR, duplicateProbability: 1 }, hold: false },
  { faults: { ...CLEAR, reorderProbability: 1 }, hold: false },
  { faults: { ...CLEAR, latencyMeanMs: 40 }, hold: false },
  { faults: { ...CLEAR, dropProbability: 0.3 }, hold: false },
];

function changedDelivery(
  faults: RoomFaultProfile,
  deliveries: readonly number[]
) {
  if (deliveries.length === 0) return faults.dropProbability > 0;
  if (deliveries.length > 1 && (faults.duplicateProbability ?? 0) > 0)
    return true;
  const canDelay =
    faults.latencyMeanMs > 0 ||
    faults.latencyJitterMs > 0 ||
    (faults.reorderProbability ?? 0) > 0;
  return canDelay && deliveries.some((ms) => ms > 0);
}

export function watchDelivery(
  { session }: { readonly session: Session },
  { faults, hold }: NetworkWindow
) {
  const from = hold ? session.trace?.records().length : undefined;
  const messages = session.decisions().sent.length;
  const changes = session.decisions().network.length;
  return () => {
    if (
      from !== undefined &&
      session.trace
        ?.records()
        .slice(from)
        .some(
          (event) => event.type === 'network' && event.op === 'hold.enqueue'
        )
    )
      return true;
    const { sent, network } = session.decisions();
    const picks = network.slice(changes);
    if (faults.latencyMeanMs > 0 && sent.length - messages > picks.length)
      return true;
    return picks.some(({ deliveries }) => changedDelivery(faults, deliveries));
  };
}

const DELIVERIES_BEFORE_QUIET = 10;

export async function roomFallsQuiet({
  kit,
  session,
}: {
  readonly kit: Pick<RoomHarnessRuntime, 'until'>;
  readonly session: Pick<Session, 'network'>;
}): Promise<void> {
  await kit.until(() => session.network.inFlight() === 0, {
    withinMs: DELIVERIES_BEFORE_QUIET * SLOWEST_DELIVERY_MS,
  });
}
