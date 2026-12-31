import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import { FixedStepSimulation } from '@product/game-simulation-shared/simulation-engine';
import { replicaTimeline } from '@product/game-simulation-shared/simulation-replica-origin';
import { letTimePass, openOnlineMatch } from '../src/online-match';
import { REAL_TIME_GAMES } from '../src/targets';

function fromFixture(
  simulation: RegisteredSimulation,
  { initialPosition, seed }: { initialPosition: string; seed: string }
) {
  const initial = present(
    simulation.codec.decode(initialPosition),
    'fixture start'
  );
  return new FixedStepSimulation(initial, simulation.step, {
    ...simulation.timing,
    seed,
  });
}

function stored(simulation: RegisteredSimulation, state: unknown) {
  const { codec } = simulation;
  const text = codec.encode(state);
  codec.encode(simulation.initialize('evict the last cached encoding'));
  const restored = present(codec.decode(text), 'a stored position');
  expect(state).toEqual(restored);
  expect(codec.encode(restored)).toBe(text);
  return restored;
}

for (const game of REAL_TIME_GAMES) {
  const { rules } = game.shared.registration;
  const simulation = present(game.shared.registration.simulation, game.label);
  const { codec, timing } = simulation;
  const { examples, refusedInputs } = game.simulationFixtures;

  for (const example of examples) {
    test(`${game.label} stores every tick of ${example.seed} and replays late controls`, () => {
      const { seed, inputs, ticks, expectedPosition } = example;
      const server = fromFixture(simulation, example);
      const device = replicaTimeline(
        simulation,
        { seed, bots: [] },
        {
          state: stored(simulation, server.current()),
          tick: 0,
          acknowledged: {},
        }
      );
      for (const input of inputs)
        expect(server.enqueue(input)).toEqual({ accepted: true });
      const history = [];
      for (let tick = 1; tick <= ticks; tick++) {
        server.advanceTicks(1);
        const state = server.current();
        expect(rules.recognizes(codec.encode(state))).toBe(true);
        history.push(stored(simulation, state));
      }
      expect(codec.encode(server.current())).toBe(expectedPosition);
      expect(codec.decode(expectedPosition.slice(0, -1))).toBeNull();

      expect(device.advanceTo(ticks)).toBe(ticks);
      if (inputs.length > 0)
        expect(codec.encode(device.present())).not.toBe(expectedPosition);
      for (const input of inputs.toReversed())
        expect(device.insert(input)).toBe('inserted');
      for (const [index, position] of history.entries())
        expect(device.heldAt(index + 1)).toEqual(position);
      expect(device.confirm(ticks)).toBe(true);
      expect(device.confirmedTick()).toBe(ticks);
      expect(codec.encode(device.confirmed())).toBe(expectedPosition);
      expect(device.pendingCount()).toBe(0);
      expect(device.acknowledgments()).toEqual(server.snapshot().acknowledged);
    });
  }

  test(`${game.label} resumes with pending controls and ignores refused inputs at every tick`, () => {
    const example = present(
      examples.find(
        (example) => example.inputs.length > 0 && example.ticks > 1
      ),
      'a multi-tick example with steering'
    );
    const { inputs, ticks, expectedPosition } = example;
    const clean = fromFixture(simulation, example);
    const first = fromFixture(simulation, example);
    const used = present(
      inputs.find(({ tick }) => tick === 1),
      'an applied input'
    );
    const pending = { ...used, sequence: inputs.length + 1, tick: ticks + 1 };
    const accepted = [...inputs, pending];
    for (const input of accepted) {
      expect(clean.enqueue(input)).toEqual({ accepted: true });
      expect(first.enqueue(input)).toEqual({ accepted: true });
      expect(first.enqueue(input)).toEqual({
        accepted: false,
        reason: 'duplicate',
      });
    }
    clean.advanceTicks(1);
    first.advanceTicks(1);
    expect(first.snapshot()).toEqual(clean.snapshot());
    const checkpoint = first.snapshot();
    const resumed = fromFixture(simulation, example);
    resumed.restore({
      ...checkpoint,
      state: stored(simulation, checkpoint.state),
    });
    for (const input of accepted)
      if (input.tick > checkpoint.tick)
        expect(resumed.enqueue(input)).toEqual({ accepted: true });
    const next = { ...used, sequence: pending.sequence + 1 };
    const limit = 1 + timing.maxInputLeadTicks;
    for (const [input, reason] of [
      [{ ...used, tick: 2 }, 'duplicate'],
      [{ ...next, tick: 1 }, 'late'],
      [{ ...next, tick: 1.5 }, 'invalid'],
      [{ ...next, tick: limit + 1 }, 'future'],
    ] as const)
      expect(resumed.enqueue(input)).toEqual({ accepted: false, reason });
    for (const junk of refusedInputs)
      expect(simulation.parseInput(junk)).toBeNull();
    for (const live of [clean, resumed])
      expect(live.enqueue({ ...next, tick: limit }).accepted).toBe(true);
    for (let tick = 2; tick <= limit; tick++) {
      clean.advanceTicks(1);
      resumed.advanceTicks(1);
      expect(resumed.snapshot()).toEqual(clean.snapshot());
      if (tick === ticks)
        expect(codec.encode(resumed.current())).toBe(expectedPosition);
    }
    expect(resumed.snapshot().acknowledged[used.playerId]).toBe(next.sequence);
  });

  test(`${game.label} lets each player steer with every difficulty of bot control`, () => {
    const bots = present(simulation.bots, 'real-time game bots');
    const match = openOnlineMatch(
      game,
      {},
      { seed: 7, options: [], underway: false }
    );
    letTimePass(match, 3_000);
    const deltaMs = 1000 / timing.tickRate;
    const applied = new Map<string, unknown>();
    match.engine.subscribeTicks((_tick, inputs) => {
      for (const input of inputs) applied.set(input.playerId, input.value);
    });
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const tick = match.engine.committedTick() + 1;
      const controls = new Map<string, unknown>();
      applied.clear();
      for (const { side, replica } of match.devices) {
        if (side === null) continue;
        const input = bots.input(match.engine.current(), side, level, {
          tick,
          deltaMs,
          elapsedMs: tick * deltaMs,
          random: () => 0.25,
        });
        for (const junk of refusedInputs)
          expect(replica.control(side, junk)).toBe(false);
        expect(replica.control(side, input)).toBe(true);
        controls.set(side, input);
      }
      letTimePass(match, 300);
      expect(controls.size).toBeGreaterThanOrEqual(2);
      expect(applied).toEqual(controls);
    }
  });
}
