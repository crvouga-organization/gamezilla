import { describe, expect, test } from 'bun:test';
import { FixedStepSimulation } from '@libs/game-simulation-shared-ts/simulation-engine';
import { SimulationStateChanged } from '@libs/game-simulation-shared-ts/simulation-messages';
import { SimulationReplica } from '@libs/game-simulation-shared-ts/simulation-replica';
import { simulationStepWithBots } from '@libs/game-simulation-shared-ts/simulation-replica-origin';
import { PLAYABLE_GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { Message } from '@pkgs/message-shared-ts/message';
import { gameSides } from '@pkgs/turn-game-shared-ts/game-rules';
import type { RegisteredSimulation } from '@pkgs/turn-game-shared-ts/game-simulation';

const SEED = 'realtime-presentation';
const EPOCH = 'game:1:0';
const SECONDS = 20;
const SETTLED_MS = 2500;
const JITTER_MS = 70;
const LATENCY_MS = 30;

type Realtime = {
  readonly id: string;
  readonly simulation: RegisteredSimulation;
  readonly bots: readonly {
    readonly side: ReturnType<typeof gameSides>[number];
    readonly difficulty: 'hard';
  }[];
};
type Frame = {
  readonly tick: number;
  readonly position: string;
  readonly running: boolean;
};

const REALTIME: readonly Realtime[] = PLAYABLE_GAME_DEFINITIONS.flatMap(
  (game) => {
    const simulation = game.registration.simulation;
    if (simulation === undefined) return [];
    return [
      {
        id: game.registration.rules.id,
        simulation,
        bots: gameSides(game.registration.rules).map((side) => ({
          side,
          difficulty: 'hard' as const,
        })),
      },
    ];
  }
);

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function authoritySnapshots(game: Realtime) {
  const { simulation } = game;
  const authority = new FixedStepSimulation(
    simulation.initialize(SEED),
    simulationStepWithBots(simulation, game.bots),
    { ...simulation.timing, seed: SEED }
  );
  const tickMs = 1000 / simulation.timing.tickRate;
  const every = simulation.timing.tickRate / simulation.timing.snapshotRate;
  const ticks = Math.floor((SECONDS * 1000) / tickMs);
  const random = seeded(11);
  const deliveries: { readonly at: number; readonly message: Message }[] = [];
  let last = 0;
  for (let tick = 1; tick <= ticks; tick++) {
    authority.advanceTicks(1);
    if (tick % every !== 0) continue;
    const snapshot = authority.snapshot();
    last = Math.max(last, tick * tickMs + LATENCY_MS + random() * JITTER_MS);
    deliveries.push({
      at: last,
      message: SimulationStateChanged({
        version: 1,
        epoch: EPOCH,
        revision: deliveries.length + 1,
        tick: snapshot.tick,
        paused: false,
        state: simulation.codec.encode(snapshot.state),
        acknowledged: snapshot.acknowledged,
      }),
    });
  }
  return deliveries;
}

function watch(game: Realtime, framesPerSecond: number): readonly Frame[] {
  const { simulation } = game;
  const time = createHarnessClock();
  const watcher = new SimulationReplica({
    simulation,
    clock: time.clock,
    send: () => null,
    measure: () => undefined,
    origin: () => ({ seed: SEED, bots: game.bots }),
    watching: () => true,
  });
  const frames: Frame[] = [];
  const frameMs = 1000 / framesPerSecond;
  const events = authoritySnapshots(game).map((delivery) => ({
    at: delivery.at,
    run: () => {
      watcher.receive(delivery.message, EPOCH);
    },
  }));
  const drawn = Math.floor((SECONDS * 1000) / frameMs);
  for (let frame = 0; frame < drawn; frame++)
    events.push({
      at: 3 + frame * frameMs,
      run: () => {
        const state = watcher.sample();
        const tick = watcher.sampledTick();
        if (state === null || tick === null) return;
        frames.push({
          tick,
          position: simulation.codec.encode(state),
          running: simulation.phase?.(state) === 'running',
        });
      },
    });
  for (const event of events.sort((a, b) => a.at - b.at)) {
    time.clock.advance(Math.max(0, event.at - time.clock.now()));
    event.run();
  }
  return frames.slice(Math.ceil(SETTLED_MS / frameMs));
}

function consecutive(frames: readonly Frame[]) {
  return frames.flatMap((after, index) => {
    const before = frames[index - 1];
    return before === undefined ? [] : [{ before, after }];
  });
}

test('every realtime game is checked here', () => {
  const ids = REALTIME.map((game) => game.id);
  expect(ids).toContain('pong');
  expect(ids).toContain('light-cycles');
});

describe.each(REALTIME)('$id watched from another device', (game) => {
  const tickRate = game.simulation.timing.tickRate;
  test.each([60, 120])(
    'at %i frames a second it plays at an even pace, never backwards',
    (framesPerSecond) => {
      const pairs = consecutive(watch(game, framesPerSecond));
      const expected = tickRate / framesPerSecond;
      const worst = Math.max(
        ...pairs.map(({ before, after }) =>
          Math.abs((after.tick - before.tick) / expected - 1)
        )
      );
      expect(pairs.length).toBeGreaterThan(framesPerSecond * 10);
      expect(worst).toBeLessThan(0.12);
    }
  );

  test.each([60, 120])(
    'at %i frames a second every frame of live play shows motion',
    (framesPerSecond) => {
      const live = consecutive(watch(game, framesPerSecond)).filter(
        ({ before, after }) => before.running && after.running
      );
      const frozen = live.filter(
        ({ before, after }) => before.position === after.position
      );
      expect(live.length).toBeGreaterThan(framesPerSecond * 2);
      expect(frozen.length / live.length).toBeLessThan(0.02);
    }
  );

  test('every presented moment is a position the board can read', () => {
    for (const frame of watch(game, 60))
      expect(game.simulation.codec.decode(frame.position)).not.toBeNull();
  });
});
