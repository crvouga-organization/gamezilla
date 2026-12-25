import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { RegisteredSimulation } from '@pkgs/turn-game-shared-ts/game-simulation';
import type { RollbackTimeline } from './rollback-timeline';

const SETTLE_MS = 200;

type Shown = { readonly tick: number; readonly state: unknown };
type Settling = {
  readonly shown: unknown;
  readonly corrected: unknown;
  readonly at: number;
};

export class SimulationCorrection {
  private shown: Shown | null = null;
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
    redraw: (tick: number) => unknown | null
  ): unknown {
    assert.number(tick, 'correction tick must be finite');
    assert.number(now, 'correction timestamp must be finite');
    const shown = this.shown;
    if (this.corrected && shown !== null) {
      const corrected = redraw(shown.tick);
      if (corrected !== null)
        this.settling = { shown: shown.state, corrected, at: now };
    }
    this.corrected = false;
    const presented = this.settled(state, now);
    this.shown = { tick, state: presented };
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
  const from = timeline.heldAt(Math.floor(tick));
  const to = timeline.heldAt(Math.ceil(tick));
  if (from === null || to === null) return null;
  const fraction = tick - Math.floor(tick);
  return fraction === 0
    ? from
    : simulation.presentation.interpolate(from, to, fraction);
}
