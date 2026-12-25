import { FixedStepSimulation } from '@libs/game-simulation-shared-ts/simulation-engine';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import type { RegisteredSimulation } from '@pkgs/turn-game-shared-ts/game-simulation';
import fc from 'fast-check';
import type { GameLaw } from './game-law-framework';
import { law, must } from './game-law-framework';
import { knownGamePositions } from './game-rules-walks';
import type { HarnessGame, SimulationHarnessGame } from './harness-game';
import {
  assertSimulationFixtures,
  type SimulationHarnessFixtures,
} from './simulation-fixtures';

type Example = SimulationHarnessFixtures['examples'][number];

function tickBatches(total: number, batch: number): readonly number[] {
  assert.positiveInteger(batch, 'tick batch size must be a positive integer');
  const count = Math.ceil(total / batch);
  assert.nonNegativeInteger(
    count,
    'tick batch count must be a non-negative integer'
  );
  return Array.from({ length: count }, (_, index) =>
    Math.min(total - index * batch, batch)
  );
}

function restoreExample(
  simulation: RegisteredSimulation,
  example: Example,
  at: number
): void {
  const initial = simulation.codec.decode(example.initialPosition);
  const options = { ...simulation.timing, seed: example.seed };
  const engine = new FixedStepSimulation(initial, simulation.step, options);
  for (const input of example.inputs) {
    const value = simulation.parseInput(input.value);
    must(
      value !== null && engine.enqueue({ ...input, value }).accepted,
      'fixture input was refused before checkpoint'
    );
  }
  engine.advanceTicks(at);
  const snapshot = engine.snapshot();
  const state = simulation.codec.decode(
    simulation.codec.encode(snapshot.state)
  );
  must(state !== null, 'checkpoint could not be decoded');
  const restored = new FixedStepSimulation(initial, simulation.step, options);
  restored.restore({ ...snapshot, state });
  for (const input of example.inputs.toReversed()) {
    const packet = { ...input, value: simulation.parseInput(input.value) };
    const accepted = restored.enqueue(packet).accepted;
    const settled = snapshot.acknowledged[input.playerId] ?? 0;
    must(
      accepted === (input.tick > at && input.sequence > settled),
      'checkpoint lost the input sequence boundary'
    );
    must(
      !restored.enqueue(packet).accepted,
      'a redelivered input was accepted'
    );
  }
  restored.advanceTicks(example.ticks - at);
  engine.advanceTicks(example.ticks - at);
  must(
    simulation.codec.encode(restored.current()) ===
      simulation.codec.encode(engine.current()) &&
      JSON.stringify(restored.snapshot().acknowledged) ===
        JSON.stringify(engine.snapshot().acknowledged),
    'restarting with reordered messages changed the outcome or acknowledgments'
  );
}

function replay(
  simulation: RegisteredSimulation,
  example: Example,
  batch: number,
  paused: boolean
): void {
  const initial = simulation.codec.decode(example.initialPosition);
  must(initial !== null, 'an initial fixture position cannot be decoded');
  const before = simulation.codec.encode(initial);
  const engine = new FixedStepSimulation(initial, simulation.step, {
    ...simulation.timing,
    seed: example.seed,
  });
  for (const input of example.inputs) {
    const value = simulation.parseInput(input.value);
    must(
      value !== null && engine.enqueue({ ...input, value }).accepted,
      'a fixture input is refused'
    );
  }
  if (paused) {
    engine.setPaused(true);
    engine.advanceTicks(batch);
    must(
      engine.snapshot().tick === 0 &&
        simulation.codec.encode(engine.snapshot().state) === before,
      'paused execution changed its tick or position'
    );
    engine.setPaused(false);
  }
  const commandKey = simulation.commands?.key(initial);
  for (const ticks of tickBatches(example.ticks, batch)) {
    engine.advanceTicks(ticks);
    must(
      simulation.commands?.key(engine.snapshot().state) === commandKey,
      'simulation steps changed the command-owned position'
    );
  }
  const expected = simulation.codec.decode(example.expectedPosition);
  must(expected !== null, 'an expected fixture position cannot be decoded');
  must(
    engine.snapshot().tick === example.ticks,
    'replay changed the number of logical ticks'
  );
  must(
    simulation.codec.encode(engine.snapshot().state) ===
      simulation.codec.encode(expected),
    'batched replay differs from the independent expected position'
  );
  must(
    simulation.codec.encode(initial) === before,
    'the simulation mutated its starting position'
  );
}

function positionOwnershipLaw(
  game: SimulationHarnessGame,
  others: readonly HarnessGame[]
): GameLaw {
  return law(
    game,
    'every known simulated position belongs to this game alone',
    () => {
      const rules = game.shared.registration.rules;
      for (const position of knownGamePositions(game)) {
        must(rules.recognizes(position), 'a known position is not recognized');
        for (const other of others)
          must(
            !other.shared.registration.rules.recognizes(position),
            `${other.label} claims ${position}`
          );
      }
      for (const other of others)
        for (const position of knownGamePositions(other))
          must(
            !rules.recognizes(position),
            `it claims ${other.label}'s ${position}`
          );
    }
  );
}

function codecLaw(
  game: SimulationHarnessGame,
  simulation: RegisteredSimulation
): GameLaw {
  return law(
    game,
    'its position codec preserves every fixture and its game namespace',
    () => {
      for (const example of game.simulationFixtures.examples) {
        for (const position of [
          example.initialPosition,
          example.expectedPosition,
        ])
          checkCodecRoundTrip(game, simulation, position);
      }
    }
  );
}

function checkCodecRoundTrip(
  game: SimulationHarnessGame,
  simulation: RegisteredSimulation,
  position: string
): void {
  const decoded = simulation.codec.decode(position);
  must(decoded !== null, 'a fixture does not decode');
  const encoded = simulation.codec.encode(decoded);
  must(
    game.shared.registration.rules.recognizes(encoded),
    'a simulated position is not recognized by its game'
  );
  const restored = simulation.codec.decode(encoded);
  must(
    restored !== null && simulation.codec.encode(restored) === encoded,
    'the position codec changes on a second round trip'
  );
}

export function gameSimulationLaws(
  game: SimulationHarnessGame,
  others: readonly HarnessGame[]
): readonly GameLaw[] {
  const simulation = game.shared.registration.simulation;
  must(simulation !== undefined, 'simulation capability is missing');
  const registered = present(simulation, 'simulation');
  return [
    positionOwnershipLaw(game, others),
    law(game, 'its refused inputs and independent state examples hold', () => {
      assertSimulationFixtures(
        registered,
        game.simulationFixtures,
        (problem) => {
          throw new Error(problem);
        }
      );
    }),
    law(
      game,
      'tick batching and pauses preserve every independently authored result',
      () => {
        assertProperty(
          `${game.label}: fixed-step examples`,
          fc.property(
            fc.constantFrom(...game.simulationFixtures.examples),
            fc.integer({
              min: 1,
              max: registered.timing.maxCatchUpTicks,
            }),
            fc.boolean(),
            (example, batch, paused) =>
              replay(registered, example, batch, paused)
          )
        );
      }
    ),
    codecLaw(game, registered),
    law(
      game,
      'every checkpoint survives restart and reversed duplicate delivery',
      () => {
        for (const example of game.simulationFixtures.examples)
          for (let at = 0; at <= example.ticks; at++)
            restoreExample(registered, example, at);
      }
    ),
  ];
}
