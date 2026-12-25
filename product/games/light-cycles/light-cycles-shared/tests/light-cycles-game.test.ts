import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import {
  createTurnGames,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import { withSimulationBots } from '@product/game-simulation-shared/simulation-bots';
import { FixedStepSimulation } from '@product/game-simulation-shared/simulation-engine';
import {
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@product/game-simulation-shared/simulation-messages';
import { SimulationReplica } from '@product/game-simulation-shared/simulation-replica';
import {
  lightCyclesDuelShared,
  lightCyclesQuadShared,
  lightCyclesTrioShared,
} from '@product/light-cycles-shared/light-cycles-game';
import {
  decodeLightCyclesPosition,
  lightCyclesStart,
} from '@product/light-cycles-shared/light-cycles-position';
import { lightCyclesRoundStart } from '@product/light-cycles-shared/light-cycles-state';

const MODES = [
  lightCyclesDuelShared,
  lightCyclesTrioShared,
  lightCyclesQuadShared,
];

test('three modes of one family each recognize only their own positions', () => {
  const games = createTurnGames(MODES.map((mode) => mode.registration));
  for (const mode of MODES) {
    const rules = mode.registration.rules;
    expect(rules.family).toBe('light-cycles');
    expect(games.forPosition(rules.initial()).id).toBe(mode.id);
    expect(mode.registration.simulation?.input).toEqual({
      mode: 'commands',
      maxPendingPerPlayer: 4,
      maxAgeTicks: 30,
    });
    expect(mode.registration.simulation?.disconnection?.policy).toBe(
      'continue'
    );
  }
  expect(
    MODES.map((mode) => gameSides(mode.registration.rules).length)
  ).toEqual([2, 3, 4]);
});

test('the target score is chosen from 1 to 9 and survives a rematch', () => {
  const rules = lightCyclesTrioShared.registration.rules;
  for (const refused of ['0', '10', 'x', '3.5'])
    expect(
      present(rules.configuration, 'rules.configuration').apply(
        rules.initial(),
        refused
      )
    ).toBeNull();
  const nine = present(
    present(rules.configuration, 'rules.configuration').apply(
      rules.initial(),
      '9'
    ),
    "rules.configuration!.apply(rules.initial(), '9')"
  );
  expect(present(decodeLightCyclesPosition(nine), 'nine').targetScore).toBe(9);
  const restarted = present(rules.configuration, 'rules.configuration').restart(
    nine
  );
  expect(
    present(decodeLightCyclesPosition(restarted), 'restarted').targetScore
  ).toBe(9);
  expect(rules.recognizes(restarted)).toBe(true);
});

test('four bots finish a seeded Quad through the real engine with one result', () => {
  const simulation = present(
    lightCyclesQuadShared.registration.simulation,
    'lightCyclesQuadShared.registration.simulation'
  );
  const step = withSimulationBots(
    simulation.step,
    (['white', 'black', 'red', 'blue'] as const).map((side) => ({
      playerId: side,
      input: (state, context) =>
        present(simulation.bots, 'simulation.bots').input(
          state,
          side,
          'hard',
          context
        ),
    })),
    simulation.parseInput
  );
  const engine = new FixedStepSimulation(simulation.initialize('quad'), step, {
    ...simulation.timing,
    seed: 'quad',
  });
  const chunk = simulation.timing.maxCatchUpTicks;
  const maxAdvances = Math.ceil(90_000 / chunk);
  for (
    let advance = 0;
    advance < maxAdvances &&
    simulation.result(engine.snapshot().state) === null;
    advance++
  )
    engine.advanceTicks(chunk);
  const finished = engine.snapshot().state;
  expect(simulation.result(finished)).not.toBeNull();
  const encoded = simulation.codec.encode(finished);
  expect(simulation.codec.decode(encoded)).toEqual(finished);
});

test('a replica sends each turn once with its round and drops outstanding turns of an ended round', () => {
  const simulation = present(
    lightCyclesDuelShared.registration.simulation,
    'lightCyclesDuelShared.registration.simulation'
  );
  const time = createHarnessClock();
  const sent: Message[] = [];
  const replica = new SimulationReplica({
    watching: () => false,
    simulation,
    clock: time.clock,
    send: (message) => {
      sent.push(message);
      return String(sent.length);
    },
    measure: () => undefined,
  });
  const state = lightCyclesStart(2, 3);
  const snapshot = (round: number, revision: number) =>
    SimulationStateChanged({
      version: 1,
      epoch: 'duel:1:0',
      revision,
      tick: revision * 3,
      paused: false,
      state: simulation.codec.encode({
        ...state,
        ...lightCyclesRoundStart(state.seats, state, round),
        round,
        roundWinner: round === 1 ? null : 'draw',
      }),
      acknowledged: {},
    });
  expect(replica.receive(snapshot(1, 1), 'duel:1:0')).toBe(true);
  expect(replica.control('white', { round: 1, heading: 'up' })).toBe(true);
  expect(replica.control('white', { round: 1, heading: 'left' })).toBe(true);
  replica.pump();
  const turns = sent.filter((message) => SubmitSimulationInput.is(message));
  expect(turns.map((message) => message.payload)).toMatchObject([
    { playerId: 'white', sequence: 1, value: { round: 1, heading: 'up' } },
    { playerId: 'white', sequence: 2, value: { round: 1, heading: 'left' } },
  ]);
  expect(replica.receive(snapshot(2, 2), 'duel:1:0')).toBe(true);
  replica.pump();
  expect(sent).toHaveLength(2);
});
