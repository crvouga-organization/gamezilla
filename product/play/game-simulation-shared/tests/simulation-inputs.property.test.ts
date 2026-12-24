import { expect, setDefaultTimeout, test } from 'bun:test';
import { FixedStepSimulation } from '@product/game-simulation-shared/simulation-engine';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { SimulationInput } from '@platform/turn-game-shared/simulation';
import fc from 'fast-check';

setDefaultTimeout(30_000);

type Command = SimulationInput<number>;

function simulation(capacity: number) {
  return new FixedStepSimulation<readonly Command[], number>(
    [],
    (state, inputs) => [...state, ...inputs],
    {
      tickRate: 60,
      maxCatchUpTicks: 6,
      maxQueuedInputs: capacity,
      maxInputLeadTicks: 6,
      seed: 'authoritative-inputs',
    }
  );
}

const batch = fc.uniqueArray(
  fc.record({
    playerId: fc.constantFrom('white', 'black'),
    sequence: fc.integer({ min: 1, max: 12 }),
    tick: fc.integer({ min: 1, max: 6 }),
    value: fc.integer(),
  }),
  {
    minLength: 3,
    maxLength: 16,
    selector: (input) => input.playerId + ':' + String(input.sequence),
  }
);

function reference(inputs: readonly Command[], tick: number) {
  return inputs
    .filter(
      (input) =>
        input.tick <= tick &&
        !inputs.some(
          (other) =>
            other.playerId === input.playerId &&
            other.tick < input.tick &&
            other.sequence > input.sequence
        )
    )
    .sort(
      (a, b) =>
        a.tick - b.tick ||
        Number(a.playerId === 'white') - Number(b.playerId === 'white') ||
        a.sequence - b.sequence
    );
}

function checkBatch(inputs: readonly Command[]) {
  const game = simulation(inputs.length);
  for (const input of inputs) {
    const packet = { ...input };
    expect(game.enqueue(packet)).toEqual({ accepted: true });
    packet.value++;
    expect(game.enqueue(packet)).toEqual({
      accepted: false,
      reason: 'duplicate',
    });
  }
  const restored = simulation(inputs.length);
  for (let tick = 1; tick <= 6; tick++) {
    game.advanceTicks(1);
    const applied = reference(inputs, tick);
    const snapshot = game.snapshot();
    expect(snapshot.state).toEqual(applied);
    const acknowledged = Object.fromEntries(
      applied.map((input) => [input.playerId, input.sequence])
    );
    expect(snapshot.acknowledged).toEqual(acknowledged);
    restored.restore(snapshot);
    for (const input of inputs.toReversed()) {
      if (input.tick <= tick) continue;
      const obsolete = input.sequence <= (acknowledged[input.playerId] ?? 0);
      expect(restored.enqueue(input)).toEqual(
        obsolete ? { accepted: false, reason: 'duplicate' } : { accepted: true }
      );
    }
    for (const seat of ['white', 'black'])
      expect(game.pendingFor(seat)).toBe(restored.pendingFor(seat));
    restored.advanceTicks(6 - tick);
    expect(restored.current()).toEqual(reference(inputs, 6));
  }
}

test('reordered duplicate deliveries and snapshot replay agree at every tick', () => {
  assertProperty('authoritative input replay', fc.property(batch, checkBatch), {
    numRuns: 160,
  });
});

test('superseded controls immediately release capacity without discarding another seat', () => {
  const game = simulation(3);
  const old = { playerId: 'white', sequence: 1, tick: 6, value: 10 };
  const latest = { ...old, sequence: 2, tick: 1 };
  const other = { ...old, playerId: 'black' };
  for (const packet of [old, latest, other])
    expect(game.enqueue(packet)).toEqual({ accepted: true });
  const fresh = { ...old, sequence: 3 };
  expect(game.enqueue(fresh)).toEqual({ accepted: false, reason: 'full' });
  game.advanceTicks(1);
  expect(game.pendingFor('white')).toBe(0);
  expect(game.pendingFor('black')).toBe(1);
  expect(game.enqueue(fresh)).toEqual({ accepted: true });
  expect(game.enqueue({ ...other, sequence: 2 })).toEqual({ accepted: true });
  game.advanceTicks(5);
  expect(game.current()).toEqual([
    latest,
    other,
    { ...other, sequence: 2 },
    fresh,
  ]);
});

test('invalid timing and corrupt restores preserve the input queue and state', () => {
  const game = simulation(2);
  game.advanceTicks(1);
  const input = { playerId: 'white', sequence: 1, tick: 7, value: 10 };
  expect(game.enqueue({ ...input, tick: 1 })).toEqual({
    accepted: false,
    reason: 'late',
  });
  expect(game.enqueue({ ...input, tick: 8 })).toEqual({
    accepted: false,
    reason: 'future',
  });
  expect(game.enqueue(input)).toEqual({ accepted: true });
  const before = game.snapshot();
  for (const sequence of [NaN, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    expect(() =>
      game.restore({ tick: 5, state: [], acknowledged: { white: sequence } })
    ).toThrow();
    expect(game.snapshot()).toEqual(before);
  }
  game.advanceTicks(6);
  expect(game.current()).toEqual([input]);
});
