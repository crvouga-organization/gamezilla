import { assert } from '@platform/assert-shared/singleton';
import type {
  SimulationInput,
  SimulationStep,
} from '@platform/turn-game-shared/simulation';
import { simulationInteger } from '@platform/turn-game-shared/simulation';
import { createSeededRng } from '@platform/uuid-shared/seeded-rng';

export type RollbackOptions = {
  readonly tickRate: number;
  readonly seed: string;
  readonly maxRollbackTicks: number;
  readonly maxPendingInputs: number;
};

export type RollbackBase<S> = {
  readonly tick: number;
  readonly state: S;
  readonly acknowledged?: Readonly<Record<string, number>>;
};

export type RollbackInsert =
  | 'inserted'
  | 'moved'
  | 'unchanged'
  | 'confirmed'
  | 'beyond-window'
  | 'full'
  | 'invalid';

function compareInputs<I>(
  a: SimulationInput<I>,
  b: SimulationInput<I>
): number {
  if (a.playerId !== b.playerId) return a.playerId < b.playerId ? -1 : 1;
  return a.sequence - b.sequence;
}

function inputKey(playerId: string, sequence: number): string {
  return `${playerId}\u0000${sequence}`;
}

function validInput<I>(input: SimulationInput<I>): boolean {
  return (
    input.playerId.length > 0 &&
    simulationInteger(input.sequence, 1) &&
    simulationInteger(input.tick, 1)
  );
}

export class RollbackTimeline<S, I> {
  private readonly random;
  private readonly deltaMs: number;
  private base: RollbackBase<S>;
  private states: S[] = [];
  private readonly byTick = new Map<number, SimulationInput<I>[]>();
  private readonly placed = new Map<string, number>();
  private readonly acknowledged = new Map<string, number>();
  private dirtyFrom = Number.POSITIVE_INFINITY;

  constructor(
    base: RollbackBase<S>,
    private readonly step: SimulationStep<S, I>,
    readonly options: RollbackOptions
  ) {
    assert.positiveInteger(
      options.tickRate,
      'rollback tickRate must be a positive integer'
    );
    assert.positiveInteger(
      options.maxRollbackTicks,
      'rollback maxRollbackTicks must be a positive integer'
    );
    assert.positiveInteger(
      options.maxPendingInputs,
      'rollback maxPendingInputs must be a positive integer'
    );
    this.random = createSeededRng(options.seed);
    this.deltaMs = 1000 / options.tickRate;
    this.base = base;
    this.reset(base);
  }

  confirmedTick(): number {
    return this.base.tick;
  }

  presentTick(): number {
    return this.base.tick + (this.states.length - 1);
  }

  confirmed(): S {
    return this.base.state;
  }

  present(): S {
    this.resolve();
    return this.stateAt(this.presentTick());
  }

  heldAt(tick: number): S | null {
    if (tick < this.base.tick || tick > this.presentTick()) return null;
    this.resolve();
    return this.stateAt(tick);
  }

  previous(): S {
    this.resolve();
    return this.stateAt(Math.max(this.base.tick, this.presentTick() - 1));
  }

  acknowledgments(): Readonly<Record<string, number>> {
    return Object.fromEntries(
      [...this.acknowledged].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    );
  }

  pendingCount(): number {
    return this.placed.size;
  }

  reset(base: RollbackBase<S>): void {
    assert.nonNegativeInteger(
      base.tick,
      'rollback base tick must be a nonnegative integer'
    );
    this.base = base;
    this.states = [base.state];
    this.byTick.clear();
    this.placed.clear();
    this.acknowledged.clear();
    for (const [player, sequence] of Object.entries(base.acknowledged ?? {}))
      this.acknowledged.set(player, sequence);
    this.dirtyFrom = Number.POSITIVE_INFINITY;
  }

  rebase(base: RollbackBase<S>): void {
    const kept: SimulationInput<I>[] = [];
    for (const inputs of this.byTick.values()) kept.push(...inputs);
    this.reset(base);
    for (const input of kept) this.insert(input);
  }

  pending(): readonly SimulationInput<I>[] {
    const inputs: SimulationInput<I>[] = [];
    for (const list of this.byTick.values()) inputs.push(...list);
    return inputs;
  }

  insert(input: SimulationInput<I>): RollbackInsert {
    const refusal = this.refusal(input);
    if (refusal !== null) return refusal;
    const key = inputKey(input.playerId, input.sequence);
    const at = this.placed.get(key);
    if (at === input.tick) return 'unchanged';
    if (at === undefined && this.placed.size >= this.options.maxPendingInputs)
      return 'full';
    if (at !== undefined) this.remove(key, at);
    this.place(key, input);
    return at === undefined ? 'inserted' : 'moved';
  }

  private refusal(input: SimulationInput<I>): RollbackInsert | null {
    if (!validInput(input)) return 'invalid';
    const settled = this.acknowledged.get(input.playerId) ?? 0;
    if (input.sequence <= settled || input.tick <= this.base.tick)
      return 'confirmed';
    if (input.tick > this.base.tick + this.options.maxRollbackTicks)
      return 'beyond-window';
    return null;
  }

  advancePrediction(at: number, request?: (target: number) => void): boolean {
    assert.number(at, 'prediction time must be finite');
    const limit = this.confirmedTick() + this.options.maxRollbackTicks;
    const through = Math.min(Math.ceil(at), limit);
    if (request) {
      this.trimPrediction(through);
      const work = this.workTo(through);
      const present = this.presentTick();
      if (work > 2 || (through + 1 >= present && present < limit))
        request(Math.min(limit, through + 3));
      if (work > 2) return false;
    }
    this.advanceTo(through);
    return true;
  }

  trimPrediction(tick: number): void {
    assert.ok(tick >= this.base.tick, 'cannot trim confirmed state');
    if (this.dirtyFrom <= this.presentTick() && tick < this.presentTick())
      this.states.length = tick - this.base.tick + 1;
  }

  workTo(tick: number): number {
    const present = this.presentTick();
    return Math.max(present, tick) - Math.min(present, this.dirtyFrom - 1);
  }

  restorePrediction(
    states: readonly S[],
    pending: readonly SimulationInput<I>[]
  ): void {
    assert.ok(
      states.length <= this.options.maxRollbackTicks,
      'prediction exceeds rollback window'
    );
    if (pending.length !== this.placed.size) return;
    if (
      pending.length &&
      JSON.stringify(this.pending()) !== JSON.stringify(pending)
    )
      return;
    this.states = [this.base.state, ...states];
    this.dirtyFrom = Number.POSITIVE_INFINITY;
  }

  advanceTo(tick: number): number {
    this.resolve();
    const limit = Math.min(
      tick,
      Number.MAX_SAFE_INTEGER,
      this.base.tick + this.options.maxRollbackTicks
    );
    const from = this.presentTick();
    for (let next = from + 1; next <= limit; next++)
      this.states.push(this.simulate(next, this.stateAt(next - 1)));
    return this.presentTick();
  }

  confirm(tick: number): boolean {
    if (!simulationInteger(tick, 0) || tick <= this.base.tick) return false;
    if (tick > this.base.tick + this.options.maxRollbackTicks) return false;
    if (tick > this.presentTick()) this.advanceTo(tick);
    this.resolve();
    const state = this.stateAt(tick);
    for (let settled = this.base.tick + 1; settled <= tick; settled++)
      this.settle(settled);
    assert.ok(
      tick > this.base.tick && tick <= this.presentTick(),
      'confirmed tick must lie within held rollback window'
    );
    this.states = this.states.slice(tick - this.base.tick);
    this.base = { tick, state };
    return true;
  }

  private settle(tick: number): void {
    const inputs = this.byTick.get(tick);
    if (inputs === undefined) return;
    for (const input of inputs) {
      this.placed.delete(inputKey(input.playerId, input.sequence));
      const previous = this.acknowledged.get(input.playerId) ?? 0;
      if (input.sequence > previous)
        this.acknowledged.set(input.playerId, input.sequence);
    }
    this.byTick.delete(tick);
  }

  private place(key: string, input: SimulationInput<I>): void {
    assert.nonEmptyString(key, 'rollback input key must be non-empty');
    assert.ok(
      input.tick > this.base.tick,
      'placed input tick must be after confirmed base tick'
    );
    const list = this.byTick.get(input.tick) ?? [];
    list.push(input);
    list.sort(compareInputs);
    this.byTick.set(input.tick, list);
    this.placed.set(key, input.tick);
    this.dirtyFrom = Math.min(this.dirtyFrom, input.tick);
  }

  private remove(key: string, tick: number): void {
    assert.nonEmptyString(key, 'rollback input key must be non-empty');
    assert.positiveInteger(tick, 'removed input tick must be positive');
    const list = this.byTick.get(tick) ?? [];
    const kept = list.filter(
      (item) => inputKey(item.playerId, item.sequence) !== key
    );
    if (kept.length === 0) this.byTick.delete(tick);
    else this.byTick.set(tick, kept);
    this.placed.delete(key);
    this.dirtyFrom = Math.min(this.dirtyFrom, tick);
  }

  private resolve(): void {
    assert.ok(
      this.states.length >= 1,
      'rollback timeline must hold at least the confirmed base state'
    );
    const present = this.presentTick();
    if (this.dirtyFrom > present) {
      this.dirtyFrom = Number.POSITIVE_INFINITY;
      return;
    }
    for (let tick = this.dirtyFrom; tick <= present; tick++)
      this.states[tick - this.base.tick] = this.simulate(
        tick,
        this.stateAt(tick - 1)
      );
    this.dirtyFrom = Number.POSITIVE_INFINITY;
  }

  private stateAt(tick: number): S {
    const state = this.states[tick - this.base.tick];
    if (state === undefined)
      throw new Error(`rollback state for tick ${tick} is not held`);
    return state;
  }

  private simulate(tick: number, from: S): S {
    return this.step(from, this.byTick.get(tick) ?? [], {
      tick,
      deltaMs: this.deltaMs,
      elapsedMs: tick * this.deltaMs,
      random: this.random.fork(String(tick)).random,
    });
  }
}
