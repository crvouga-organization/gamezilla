import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import type {
  SimulationInput,
  SimulationStep,
} from '@platform/turn-game-shared/simulation';
import { createSeededRng } from '@platform/uuid-shared/seeded-rng';
import {
  type RollbackOptions,
  RollbackTimeline,
} from '@product/game-simulation-shared/rollback-timeline';
import { SimulationCommandOutbox } from '@product/game-simulation-shared/simulation-command-outbox';
import fc from 'fast-check';

const OPTIONS: RollbackOptions = {
  tickRate: 60,
  seed: 'rollback',
  maxRollbackTicks: 12,
  maxPendingInputs: 3,
};

const step: SimulationStep<number, number> = (state, inputs, context) => {
  let next = (state * 31 + context.tick) % 2_147_483_647;
  for (const input of inputs)
    next =
      (next * 17 + input.value * 7 + input.sequence + input.playerId.length) %
      2_147_483_647;
  return (next + Math.floor(context.random() * 1000)) % 2_147_483_647;
};

function replay(
  inputs: ReadonlyMap<string, SimulationInput<number>>,
  through: number
): number[] {
  const rng = createSeededRng(OPTIONS.seed);
  const states = [0];
  for (let tick = 1; tick <= through; tick++) {
    const at = [...inputs.values()]
      .filter((input) => input.tick === tick)
      .sort((a, b) =>
        a.playerId !== b.playerId
          ? a.playerId < b.playerId
            ? -1
            : 1
          : a.sequence - b.sequence
      );
    states.push(
      step(states[tick - 1] ?? 0, at, {
        tick,
        deltaMs: 1000 / OPTIONS.tickRate,
        elapsedMs: (tick * 1000) / OPTIONS.tickRate,
        random: rng.fork(String(tick)).random,
      })
    );
  }
  return states;
}

const operation = fc.oneof(
  fc.record({
    kind: fc.constant('insert' as const),
    playerId: fc.constantFrom('left', 'right'),
    sequence: fc.integer({ min: 1, max: 12 }),
    offset: fc.integer({ min: -2, max: 15 }),
    value: fc.integer({ min: -3, max: 3 }),
  }),
  fc.record({
    kind: fc.constant('advance' as const),
    by: fc.integer({ min: 0, max: 6 }),
  }),
  fc.record({
    kind: fc.constant('confirm' as const),
    by: fc.integer({ min: 0, max: 8 }),
  }),
  fc.record({
    kind: fc.constant('rebase' as const),
    by: fc.integer({ min: 0, max: 14 }),
  })
);
type Operation = typeof operation extends fc.Arbitrary<infer T> ? T : never;

type Model = {
  readonly timeline: RollbackTimeline<number, number>;
  base: number;
  head: number;
  readonly accepted: Map<string, SimulationInput<number>>;
};

function settled(model: Model): Record<string, number> {
  const result: Record<string, number> = {};
  for (const input of model.accepted.values())
    if (input.tick <= model.base)
      result[input.playerId] = Math.max(
        result[input.playerId] ?? 0,
        input.sequence
      );
  return result;
}

function pending(model: Model) {
  return [...model.accepted.values()].filter((i) => i.tick > model.base);
}

function rebase(model: Model, tick: number): void {
  const states = replay(model.accepted, tick);
  model.base = tick;
  model.head = tick;
  const acknowledged = settled(model);
  for (const [key, input] of model.accepted)
    if (
      input.tick > tick &&
      input.sequence <= (acknowledged[input.playerId] ?? 0)
    )
      model.accepted.delete(key);
  model.timeline.rebase({ tick, state: states[tick] ?? 0, acknowledged });
}

function admission(model: Model, input: SimulationInput<number>, key: string) {
  if (input.tick < 1) return 'invalid';
  if (
    input.tick <= model.base ||
    input.sequence <= (settled(model)[input.playerId] ?? 0)
  )
    return 'confirmed';
  if (input.tick - model.base > OPTIONS.maxRollbackTicks)
    return 'beyond-window';
  const old = model.accepted.get(key);
  if (old) return old.tick === input.tick ? 'unchanged' : 'moved';
  return pending(model).length === OPTIONS.maxPendingInputs
    ? 'full'
    : 'inserted';
}

function apply(model: Model, op: Operation): void {
  const { timeline, accepted, base, head } = model;
  if (op.kind === 'advance') {
    model.head = Math.min(head + op.by, base + OPTIONS.maxRollbackTicks);
    expect(timeline.advanceTo(head + op.by)).toBe(model.head);
    return;
  }
  if (op.kind === 'confirm') {
    expect(timeline.confirm(base + op.by)).toBe(op.by > 0);
    model.base += op.by;
    model.head = Math.max(head, model.base);
    return;
  }
  if (op.kind === 'rebase') {
    rebase(model, base + op.by);
    return;
  }
  const input = {
    playerId: op.playerId,
    sequence: op.sequence,
    tick: base + op.offset,
    value: op.value,
  };
  const key = op.playerId + ':' + String(op.sequence);
  const expected = admission(model, input, key);
  expect(timeline.insert(input)).toBe(expected);
  if (expected === 'inserted' || expected === 'moved') accepted.set(key, input);
}

test('rolled-back present always equals replaying every accepted input from the start', () => {
  assertProperty(
    'rollback equals straight replay',
    fc.property(fc.array(operation, { maxLength: 80 }), (operations) => {
      const model: Model = {
        timeline: new RollbackTimeline({ tick: 0, state: 0 }, step, OPTIONS),
        base: 0,
        head: 0,
        accepted: new Map(),
      };
      for (const op of operations) {
        apply(model, op);
        const { timeline } = model;
        expect(timeline.confirmedTick()).toBe(model.base);
        expect(timeline.presentTick()).toBe(model.head);
        expect(timeline.pendingCount()).toBe(pending(model).length);
        expect(timeline.acknowledgments()).toEqual(settled(model));
        const states = replay(model.accepted, model.head);
        expect(timeline.present()).toBe(states[timeline.presentTick()] ?? -1);
        expect(timeline.confirmed()).toBe(
          states[timeline.confirmedTick()] ?? -1
        );
        expect(
          timeline.presentTick() - timeline.confirmedTick()
        ).toBeLessThanOrEqual(OPTIONS.maxRollbackTicks);
      }
    }),
    { numRuns: 400 }
  );
});

test('confirmed inputs are final: a later copy or move of them is refused', () => {
  const timeline = new RollbackTimeline({ tick: 0, state: 0 }, step, OPTIONS);
  const input = { playerId: 'left', sequence: 1, tick: 3, value: 1 };
  expect(timeline.insert(input)).toBe('inserted');
  expect(timeline.confirm(5)).toBe(true);
  expect(timeline.insert({ ...input, tick: 7 })).toBe('confirmed');
  expect(timeline.insert({ ...input, sequence: 2, tick: 5 })).toBe('confirmed');
  expect(timeline.acknowledgments()).toEqual({ left: 1 });
});

test('prediction never runs further ahead of confirmation than the window', () => {
  const timeline = new RollbackTimeline({ tick: 10, state: 0 }, step, OPTIONS);
  expect(timeline.advanceTo(1000)).toBe(10 + OPTIONS.maxRollbackTicks);
  expect(
    timeline.insert({ playerId: 'left', sequence: 1, tick: 23, value: 1 })
  ).toBe('beyond-window');
  expect(timeline.confirm(14)).toBe(true);
  expect(timeline.advanceTo(1000)).toBe(14 + OPTIONS.maxRollbackTicks);
});

test('a remote acknowledgment cannot overflow a live seat or consume capacity', () => {
  const outbox = new SimulationCommandOutbox(2);
  expect(outbox.next('white', 0)).toBe(1);
  expect(outbox.next('white', Number.MAX_SAFE_INTEGER)).toBeNull();
  expect(outbox.next('white', 0)).toBe(2);
  expect(outbox.next('white', 0)).toBeNull();
  expect(outbox.next('black', 0)).toBe(1);
  outbox.acknowledge({ white: 1 }, undefined);
  outbox.acknowledge({ white: 0 }, undefined);
  expect(outbox.outstanding()).toBe(2);
  expect(outbox.next('white', 0)).toBe(3);
  outbox.acknowledge({}, 2);
  expect(outbox.outstanding()).toBe(0);
  expect(outbox.next('white', undefined)).toBe(4);
});

test('the final representable simulation tick can be advanced and committed once', () => {
  const tick = Number.MAX_SAFE_INTEGER;
  const timeline = new RollbackTimeline(
    { tick: tick - 2, state: 0 },
    (n) => n + 1,
    OPTIONS
  );
  expect(timeline.advanceTo(tick)).toBe(tick);
  expect(timeline.present()).toBe(2);
  expect(timeline.confirm(tick)).toBe(true);
  expect(timeline.advanceTo(tick)).toBe(tick);
  expect(timeline.confirmed()).toBe(2);
});

test('an empty prediction still presents the confirmed state after a correction', () => {
  const timeline = new RollbackTimeline({ tick: 4, state: 7 }, step, OPTIONS);
  timeline.restorePrediction([8, 9], []);
  timeline.rebase({ tick: 5, state: 20 });
  timeline.restorePrediction([], []);
  expect(timeline.confirmedTick()).toBe(5);
  expect(timeline.presentTick()).toBe(5);
  expect(timeline.previous()).toBe(20);
  expect(timeline.present()).toBe(20);
  expect(timeline.heldAt(6)).toBeNull();
});

test('prepared prediction cannot overwrite newer local input', () => {
  const timeline = new RollbackTimeline({ tick: 0, state: 0 }, step, OPTIONS);
  timeline.restorePrediction([10], []);
  expect(timeline.present()).toBe(10);
  const input = { playerId: 'left', sequence: 1, tick: 1, value: 2 };
  timeline.insert(input);
  const expected = timeline.present();
  timeline.restorePrediction([11], []);
  expect(timeline.present()).toBe(expected);
  timeline.restorePrediction([12], [{ ...input, value: 3 }]);
  expect(timeline.present()).toBe(expected);
  timeline.restorePrediction([13], [input]);
  expect(timeline.present()).toBe(13);
});

test('restored predictions and rebases defer the base read until a local rollback needs it', () => {
  let reads = 0;
  const base = (tick: number) => ({
    tick,
    get state() {
      reads++;
      return tick;
    },
  });
  const timeline = new RollbackTimeline<number, number>(
    base(0),
    (previous, inputs) => previous + 1 + (inputs[0]?.value ?? 0),
    OPTIONS
  );
  timeline.rebase(base(3));
  timeline.restorePrediction([4, 5, 6], []);
  expect(timeline.present()).toBe(6);
  expect(timeline.previous()).toBe(5);
  expect(
    timeline.insert({ playerId: 'left', sequence: 1, tick: 4, value: 10 })
  ).toBe('inserted');
  timeline.trimPrediction(4);
  expect(timeline.presentTick()).toBe(4);
  expect(reads).toBe(0);
  expect(timeline.present()).toBe(14);
  expect(reads).toBe(1);
  expect(timeline.advanceTo(6)).toBe(6);
  expect(timeline.confirm(5)).toBe(true);
  expect(timeline.confirmed()).toBe(15);
  expect(timeline.previous()).toBe(15);
  expect(timeline.present()).toBe(16);
  expect(reads).toBe(1);
});
