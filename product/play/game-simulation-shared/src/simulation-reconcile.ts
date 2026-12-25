import { assert } from '@platform/assert-shared/singleton';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import type { SimulationSnapshotPayload } from './simulation-messages';
import {
  replicaTimeline,
  type SimulationOrigin,
} from './simulation-replica-origin';

type Comparison = { readonly predicted: unknown; readonly agreed: boolean };
type Timeline = ReturnType<typeof replicaTimeline>;

export function reconcileTimeline(
  simulation: RegisteredSimulation,
  timeline: Timeline | null,
  frame: {
    readonly snapshot: SimulationSnapshotPayload;
    readonly state: unknown;
    readonly origin: () => SimulationOrigin;
  },
  prepared?: Comparison
) {
  const { snapshot, state, origin } = frame;
  assert.nonNegativeInteger(snapshot.tick, 'reconcile tick invalid');
  const base = {
    tick: snapshot.tick,
    state,
    acknowledged: snapshot.acknowledged,
  };
  if (snapshot.paused) return { timeline: null, comparison: null };
  if (timeline === null)
    return {
      timeline: replicaTimeline(simulation, origin(), base),
      comparison: null,
    };
  if (snapshot.tick <= timeline.confirmedTick())
    return { timeline, comparison: null };
  if (prepared) {
    timeline.rebase(
      prepared.agreed ? { ...base, state: prepared.predicted } : base
    );
    return { timeline, comparison: prepared };
  }
  const predicted = timeline.confirm(snapshot.tick)
    ? timeline.confirmed()
    : null;
  const agreed =
    predicted !== null && simulation.codec.encode(predicted) === snapshot.state;
  if (!agreed) timeline.rebase(base);
  return { timeline, comparison: { predicted, agreed } };
}
