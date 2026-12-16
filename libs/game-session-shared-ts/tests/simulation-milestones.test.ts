import { expect, test } from 'bun:test';
import { defineGame } from '@libs/game-session-shared-ts/game-definition';
import { gameSessionPositionAt } from '@libs/game-session-shared-ts/game-session-position';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import { LocalSimulationSession } from '@libs/game-session-shared-ts/simulation-local-session';
import {
  RequestSimulationSnapshot,
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@libs/game-simulation-shared-ts/simulation-messages';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { defineSimulation } from '@pkgs/turn-game-shared-ts/game-simulation';
import { z } from 'zod';
import { liveSessionRoom } from './reference-live-session-room';
import {
  type RaceState,
  raceStep,
  simulationOptions,
} from './reference-simulation';

const schema = z
  .object({
    distance: z.number(),
    luck: z.number(),
    inputs: z.array(z.string()),
  })
  .strict();

const codec = {
  encode: (state: RaceState) => `race-live:${JSON.stringify(state)}`,
  decode: (position: string): RaceState | null => {
    if (!position.startsWith('race-live:')) return null;
    try {
      return schema.parse(JSON.parse(position.slice(10)));
    } catch {
      return null;
    }
  },
};

const initial = (): RaceState => ({ distance: 0, luck: 0, inputs: [] });

const milestoneRace = defineSimulation(
  {
    initialize: initial,
    parseInput: (value) =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
        ? value
        : null,
    step: (state, inputs, context) =>
      state.distance >= 1000 ? state : raceStep(state, inputs, context),
    result: (state) =>
      state.distance >= 1000
        ? { winner: 'white', reason: 'finish line' }
        : null,
    checkpointKey: (state) => String(Math.floor(state.distance / 250)),
    milestone: (before, after) => {
      const beforeBand = Math.floor(before.distance / 250);
      const afterBand = Math.floor(after.distance / 250);
      if (afterBand <= beforeBand) return null;
      return { label: `Band ${afterBand}` };
    },
  },
  codec,
  { ...simulationOptions, snapshotRate: 20 },
  {
    presentation: {
      interpolate: (previous, current, fraction) =>
        fraction < 1 ? previous : current,
      settle: (state) => state,
    },
    bots: {
      input: (_state, _player, _difficulty, context) =>
        Math.floor(context.random() * 10),
    },
  }
);

const raceWithMilestones = defineGame({
  rules: {
    id: 'milestone-race',
    initial: () => codec.encode(initial()),
    recognizes: (position) => codec.decode(position) !== null,
  },
  simulation: milestoneRace,
  capabilities: {
    'vs-human': { localPlayers: true },
  },
});

async function runRaceAndFinish(
  local: LocalSimulationSession,
  advanceClock: () => void
): Promise<void> {
  await local.flush();
  let latestEpoch = '';
  const unsubscribe = local.subscribe((message) => {
    if (SimulationStateChanged.is(message)) {
      latestEpoch = message.payload.epoch;
    }
  });
  local.send(RequestSimulationSnapshot({ version: 1 }));
  await local.flush();
  local.send(
    SubmitSimulationInput({
      version: 1,
      epoch: latestEpoch,
      playerId: 'white',
      sequence: 1,
      tick: 1,
      value: 4,
    })
  );
  for (let index = 0; index < 70; index += 1) {
    advanceClock();
    await local.flush();
  }
  unsubscribe();
}

test('records simulation milestones without polluting moves and replays each checkpoint position', async () => {
  const rig = await liveSessionRoom(true, raceWithMilestones);
  const alice = await rig.connect('alice');
  const rules = createTurnGames([raceWithMilestones.registration]);
  present(
    rig.transports.get('alice'),
    "rig.transports.get('alice')"
  ).closeFromServer();
  let sequence = 0;
  const errors: unknown[] = [];
  const local = new LocalSimulationSession({
    room: alice,
    owner: 'alice',
    rules,
    ...rig,
    createId: () => `milestone-${++sequence}`,
    onError: (error) => errors.push(error),
  });
  try {
    await runRaceAndFinish(local, () => rig.clock.advance(1000 / 60));
    const finished = present(
      GameSessionsAttr.from(alice.state.read()).current,
      'finished session'
    );
    expect(errors).toEqual([]);
    expect(finished.status).toBe('completed');
    expect(finished.moves).toEqual([]);
    const milestones = finished.milestones ?? [];
    expect(milestones.length).toBeGreaterThan(0);
    expect(gameSessionPositionAt(finished, 0, rules)).toBe(
      raceWithMilestones.registration.rules.initial()
    );
    for (const [index, entry] of milestones.entries()) {
      expect(gameSessionPositionAt(finished, index + 1, rules)).toBe(
        entry.position
      );
    }
  } finally {
    local.dispose();
    rig.dispose();
  }
});
