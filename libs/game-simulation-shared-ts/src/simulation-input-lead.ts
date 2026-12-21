import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { RegisteredSimulation } from '@pkgs/turn-game-shared-ts/game-simulation';

const INITIAL_LEAD_TICKS = 3;
const SAFETY_TICKS = 2;
const SMOOTHING = 0.25;

export class SimulationInputLead {
  private ticks: number;

  constructor(
    private readonly initialTicks: number,
    private readonly maxTicks: number
  ) {
    assert.nonNegative(
      initialTicks,
      'input lead initialTicks must be nonnegative'
    );
    assert.ok(
      Number.isFinite(maxTicks) && maxTicks >= initialTicks,
      'input lead bounds must be ordered and nonnegative'
    );
    this.ticks = initialTicks;
  }

  current(): number {
    return this.ticks;
  }

  observe(stampedTick: number, serverTick: number): void {
    assert.number(stampedTick, 'stamped tick must be finite');
    assert.number(serverTick, 'server tick must be finite');
    const margin = stampedTick - serverTick;
    const correction = SAFETY_TICKS - margin;
    const next = this.ticks + SMOOTHING * correction;
    this.ticks = Math.max(0, Math.min(this.maxTicks, next));
  }

  reset(): void {
    assert.nonNegative(
      this.initialTicks,
      'input lead initialTicks must remain nonnegative'
    );
    this.ticks = this.initialTicks;
  }
}

export function onDeviceInputLead(): SimulationInputLead {
  return new SimulationInputLead(0, 0);
}

export function networkInputLead(
  timing: RegisteredSimulation['timing']
): SimulationInputLead {
  return new SimulationInputLead(
    Math.min(INITIAL_LEAD_TICKS, timing.maxInputLeadTicks),
    Math.max(
      0,
      Math.min(timing.maxInputLeadTicks - 2, Math.ceil(timing.tickRate / 2) - 1)
    )
  );
}
