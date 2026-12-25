import { assert } from '@platform/assert-shared/singleton';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import type { RollbackTimeline } from './rollback-timeline';

const SETTLE_MS = 200;

type Settling = {
  readonly shown: unknown;
  readonly corrected: unknown;
  readonly at: number;
};

export class SimulationCorrection {
  private shown: unknown = null;
  private shownTick = 0;
  private settling: Settling | null = null;
  private corrected = false;

  constructor(private readonly simulation: RegisteredSimulation) {}

  mark(): void {
    assert.defined(
      this.simulation,
      'simulation correction requires a registered simulation'
    );
    this.corrected = true;
  }

  reset(): void {
    assert.defined(
      this.simulation,
      'simulation correction requires a registered simulation'
    );
    this.shown = null;
    this.settling = null;
    this.corrected = false;
  }

  present(
    state: unknown,
    tick: number,
    now: number,
    timeline: RollbackTimeline<unknown, unknown>
  ): unknown {
    assert.number(tick, 'correction tick must be finite');
    assert.number(now, 'correction timestamp must be finite');
    const shown = this.shown;
    if (this.corrected && shown !== null) {
      const corrected = redrawnAt(this.simulation, timeline, this.shownTick);
      if (corrected !== null) this.settling = { shown, corrected, at: now };
    }
    this.corrected = false;
    const presented = this.settled(state, now);
    this.shownTick = tick;
    this.shown = presented;
    return presented;
  }

  private settled(state: unknown, now: number): unknown {
    assert.number(now, 'correction settle timestamp must be finite');
    const settling = this.settling;
    if (settling === null) return state;
    const weight = 1 - (now - settling.at) / SETTLE_MS;
    if (!(weight > 0)) {
      this.settling = null;
      return state;
    }
    return this.simulation.presentation.settle(
      state,
      settling.shown,
      settling.corrected,
      Math.min(1, weight)
    );
  }
}

export function redrawnAt(
  simulation: RegisteredSimulation,
  timeline: RollbackTimeline<unknown, unknown>,
  tick: number
): unknown | null {
  const floor = Math.floor(tick);
  const from = timeline.heldAt(floor);
  if (from === null || tick === floor) return from;
  const to = timeline.heldAt(floor + 1);
  return to === null
    ? null
    : simulation.presentation.interpolate(from, to, tick - floor);
}
