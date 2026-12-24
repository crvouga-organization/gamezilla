import type { Measurement } from '@platform/openslo-shared/evaluate';
import type { MeasureContext } from '@platform/openslo-shared/registry';
import { bindObjectives } from '@platform/openslo-shared/registry';
import { SYNC_TARGET, syncSetup } from '@platform/sync-engine-harness/system';
import { noteArrivals } from './note-arrivals';

const EVALUATED_AT_MS = Date.UTC(2026, 8, 28, 12);
const SEED = 1;

async function noteArrivalTime(context: MeasureContext): Promise<Measurement> {
  const { arrivals, endMs } = await noteArrivals(() =>
    SYNC_TARGET.open(syncSetup(SEED))
  );
  return {
    kind: 'samples',
    samples: arrivals.map((arrival) => ({
      atMs: context.endMs - (endMs - arrival.writtenAtMs),
      value: arrival.tookMs,
    })),
  };
}

bindObjectives({
  spec: 'note-delivery',
  measure: { 'note-arrival-time': noteArrivalTime },
  nowMs: () => EVALUATED_AT_MS,
});
