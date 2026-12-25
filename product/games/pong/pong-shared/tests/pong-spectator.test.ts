import { expect, test } from 'bun:test';
import { FixedStepSimulation } from '@libs/game-simulation-shared-ts/simulation-engine';
import { SimulationStateChanged } from '@libs/game-simulation-shared-ts/simulation-messages';
import { SimulationReplica } from '@libs/game-simulation-shared-ts/simulation-replica';
import { PONG_CONFIG } from '@libs/pong-shared-ts/pong-config';
import { pongGameShared } from '@libs/pong-shared-ts/pong-game';
import type { PongState } from '@libs/pong-shared-ts/pong-state';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { Message } from '@pkgs/message-shared-ts/message';

const SEED = 'pong-spectator';
const EPOCH = 'game:1:0';
const simulation = present(
  pongGameShared.registration.simulation,
  'pongGameShared.registration.simulation'
);
const TICK_MS = 1000 / simulation.timing.tickRate;
const SNAPSHOT_TICKS =
  simulation.timing.tickRate / simulation.timing.snapshotRate;
const FRAME_MS = 1000 / 60;
const PADDLE_STEP_PER_FRAME = PONG_CONFIG.paddleSpeed / 60;
const INPUT_TICKS = 6;
const PADDLE_TURN_TICKS = 24;
const SETTLED_MS = 4000;
const STALL_MS = 250;

type Network = {
  readonly seconds: number;
  readonly jitterMs: number;
  readonly stallAtMs?: number;
};
type Delivery = { readonly at: number; readonly message: Message };
type Frame = { readonly tick: number; readonly state: PongState };

function isPong(value: unknown): value is PongState {
  return value !== null && typeof value === 'object' && 'paddles' in value;
}

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function remotePlayerSnapshots(seconds: number): readonly Message[] {
  const authority = new FixedStepSimulation(
    simulation.initialize(SEED),
    (state, inputs, context) => simulation.step(state, inputs, context),
    { ...simulation.timing, seed: SEED }
  );
  const snapshots: Message[] = [];
  const ticks = Math.floor((seconds * 1000) / TICK_MS);
  for (let tick = 1; tick <= ticks; tick++) {
    if (tick % INPUT_TICKS === 1)
      authority.enqueue({
        playerId: 'white',
        sequence: Math.ceil(tick / INPUT_TICKS),
        tick: authority.committedTick() + 1,
        value: {
          kind: 'direction',
          direction: Math.floor(tick / PADDLE_TURN_TICKS) % 2 === 0 ? 1 : -1,
        },
      });
    authority.advanceTicks(1);
    if (tick % SNAPSHOT_TICKS !== 0) continue;
    const snapshot = authority.snapshot();
    snapshots.push(
      SimulationStateChanged({
        version: 1,
        epoch: EPOCH,
        revision: snapshots.length + 1,
        tick: snapshot.tick,
        paused: false,
        state: simulation.codec.encode(snapshot.state),
        acknowledged: snapshot.acknowledged,
      })
    );
  }
  return snapshots;
}

function overNetwork(
  snapshots: readonly Message[],
  network: Network
): readonly Delivery[] {
  const random = seeded(7);
  let last = 0;
  return snapshots.map((message, index) => {
    const sentAt = (index + 1) * SNAPSHOT_TICKS * TICK_MS;
    last = Math.max(last, sentAt + 30 + random() * network.jitterMs);
    const stall = network.stallAtMs;
    if (stall !== undefined && sentAt >= stall && sentAt < stall + STALL_MS)
      last = Math.max(last, stall + STALL_MS);
    return { at: last, message };
  });
}

function watchRally(network: Network): readonly Frame[] {
  const time = createHarnessClock();
  const watcher = new SimulationReplica({
    simulation,
    clock: time.clock,
    send: () => '1',
    measure: () => undefined,
    origin: () => ({ seed: SEED, bots: [] }),
    watching: () => true,
  });
  const frames: Frame[] = [];
  const draw = () => {
    const state = watcher.sample();
    const tick = watcher.sampledTick();
    if (isPong(state) && tick !== null) frames.push({ tick, state });
  };
  const events = overNetwork(
    remotePlayerSnapshots(network.seconds),
    network
  ).map((delivery) => ({
    at: delivery.at,
    run: () => {
      watcher.receive(delivery.message, EPOCH);
    },
  }));
  const drawn = Math.floor((network.seconds * 1000) / FRAME_MS);
  for (let frame = 0; frame < drawn; frame++)
    events.push({ at: 5 + frame * FRAME_MS, run: draw });
  for (const event of events.sort((a, b) => a.at - b.at)) {
    time.clock.advance(Math.max(0, event.at - time.clock.now()));
    event.run();
  }
  return frames.slice(Math.ceil(SETTLED_MS / FRAME_MS));
}

function consecutive(frames: readonly Frame[]) {
  return frames.flatMap((after, index) => {
    const before = frames[index - 1];
    return before === undefined ? [] : [{ before, after }];
  });
}

function roughness(frames: readonly Frame[]) {
  let worstPace = 0;
  let worstPaddleStep = 0;
  let paddleReversals = 0;
  let heading = 0;
  for (const { before, after } of consecutive(frames)) {
    const pace = (after.tick - before.tick) / (FRAME_MS / TICK_MS);
    worstPace = Math.max(worstPace, Math.abs(pace - 1));
    const step = after.state.paddles.left.y - before.state.paddles.left.y;
    worstPaddleStep = Math.max(worstPaddleStep, Math.abs(step));
    const direction = Math.sign(step);
    if (direction !== 0 && heading !== 0 && direction !== heading)
      paddleReversals += 1;
    if (direction !== 0) heading = direction;
  }
  return { worstPace, worstPaddleStep, paddleReversals };
}

test('a watching device plays the rally at an even pace despite uneven snapshot arrival', () => {
  const frames = watchRally({ seconds: 9, jitterMs: 70 });
  const shown = roughness(frames);
  const watchedTicks = (frames.length * FRAME_MS) / TICK_MS;
  expect(shown.worstPace).toBeLessThan(0.12);
  expect(shown.worstPaddleStep).toBeLessThanOrEqual(
    PADDLE_STEP_PER_FRAME * 1.15
  );
  expect(shown.paddleReversals).toBeLessThanOrEqual(
    Math.ceil(watchedTicks / PADDLE_TURN_TICKS)
  );
});

test('a watching device holds through a network stall instead of guessing and snapping back', () => {
  const frames = watchRally({ seconds: 9, jitterMs: 70, stallAtMs: 6000 });
  expect(roughness(frames).worstPaddleStep).toBeLessThanOrEqual(
    PADDLE_STEP_PER_FRAME * 1.15
  );
  for (const { before, after } of consecutive(frames))
    expect(after.tick).toBeGreaterThanOrEqual(before.tick);
});
