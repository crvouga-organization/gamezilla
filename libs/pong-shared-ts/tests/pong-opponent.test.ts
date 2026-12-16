import { expect, test } from 'bun:test';
import { FixedStepSimulation } from '@libs/game-simulation-shared-ts/simulation-engine';
import {
  SimulationInputRelayed,
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@libs/game-simulation-shared-ts/simulation-messages';
import { SimulationReplica } from '@libs/game-simulation-shared-ts/simulation-replica';
import { PONG_CONFIG } from '@libs/pong-shared-ts/pong-config';
import { pongGameShared } from '@libs/pong-shared-ts/pong-game';
import type { PongState } from '@libs/pong-shared-ts/pong-state';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { Message } from '@pkgs/message-shared-ts/message';

const SEED = 'pong-opponent';
const EPOCH = 'game:1:0';
const ONE_WAY_MS = 80;
const SECONDS = 12;
const SETTLED_FRAMES = 60;
const simulation = present(
  pongGameShared.registration.simulation,
  'pongGameShared.registration.simulation'
);
const TICK_MS = 1000 / simulation.timing.tickRate;
const FRAME_MS = 1000 / 60;
const SNAPSHOT_TICKS =
  simulation.timing.tickRate / simulation.timing.snapshotRate;
const PADDLE_STEP_PER_FRAME = PONG_CONFIG.paddleSpeed / 60;

type Event = { readonly at: number; readonly run: () => void };
type Frame = { readonly tick: number; readonly opponent: number };

function isPong(value: unknown): value is PongState {
  return value !== null && typeof value === 'object' && 'paddles' in value;
}

function networkedMatch() {
  const time = createHarnessClock();
  const authority = new FixedStepSimulation(
    simulation.initialize(SEED),
    (state, inputs, context) => simulation.step(state, inputs, context),
    { ...simulation.timing, seed: SEED }
  );
  const events: Event[] = [];
  const later = (ms: number, run: () => void) =>
    events.push({ at: time.clock.now() + ms, run });
  const outboxes: Record<'alice' | 'bob', Message[]> = { alice: [], bob: [] };
  const device = (name: keyof typeof outboxes) =>
    new SimulationReplica({
      simulation,
      clock: time.clock,
      watching: () => false,
      send: (message) => {
        outboxes[name].push(message);
        return String(outboxes[name].length);
      },
      measure: () => undefined,
      origin: () => ({ seed: SEED, bots: [] }),
    });
  const devices = { alice: device('alice'), bob: device('bob') };
  const broadcast = (message: Message) => {
    later(ONE_WAY_MS, () => devices.alice.receive(message, EPOCH));
    later(ONE_WAY_MS, () => devices.bob.receive(message, EPOCH));
  };
  const submit = (name: keyof typeof outboxes) => {
    for (const message of outboxes[name].splice(0))
      if (SubmitSimulationInput.is(message))
        later(ONE_WAY_MS, () => {
          const at = authority.committedTick();
          const input = {
            ...message.payload,
            tick: Math.max(message.payload.tick, at + 1),
          };
          if (authority.enqueue(input).accepted)
            broadcast(SimulationInputRelayed({ ...input, at }));
        });
  };
  return { time, authority, events, devices, broadcast, submit };
}

function playMatch(): readonly Frame[] {
  const match = networkedMatch();
  const { alice, bob } = match.devices;
  const ticks = Math.floor((SECONDS * 1000) / TICK_MS);
  for (let tick = 1; tick <= ticks; tick++)
    match.events.push({
      at: tick * TICK_MS,
      run: () => {
        match.authority.advanceTicks(1);
        if (tick % SNAPSHOT_TICKS !== 0) return;
        const snapshot = match.authority.snapshot();
        match.broadcast(
          SimulationStateChanged({
            version: 1,
            epoch: EPOCH,
            revision: tick / SNAPSHOT_TICKS,
            tick: snapshot.tick,
            paused: false,
            state: simulation.codec.encode(snapshot.state),
            acknowledged: snapshot.acknowledged,
          })
        );
      },
    });
  const frames: Frame[] = [];
  const drawn = Math.floor((SECONDS * 1000) / FRAME_MS);
  for (let frame = 0; frame < drawn; frame++)
    match.events.push({
      at: 7 + frame * FRAME_MS,
      run: () => {
        const turning = Math.floor(match.time.clock.now() / 400) % 2 === 0;
        bob.control('black', {
          kind: 'direction',
          direction: turning ? 1 : -1,
        });
        const before = alice.sample();
        if (isPong(before))
          alice.control('white', {
            kind: 'target',
            target: before.ball.y / PONG_CONFIG.height,
          });
        bob.pump();
        alice.pump();
        const seen = alice.sample();
        const tick = alice.sampledTick();
        if (isPong(seen) && tick !== null)
          frames.push({ tick, opponent: seen.paddles.right.y });
        match.submit('alice');
        match.submit('bob');
      },
    });
  for (const event of runInOrder(match.events)) {
    match.time.clock.advance(Math.max(0, event.at - match.time.clock.now()));
    event.run();
  }
  return frames.slice(SETTLED_FRAMES);
}

function* runInOrder(events: Event[]): Generator<Event> {
  const limit = events.length * 8;
  for (let index = 0; index < limit && events.length > 0; index++) {
    events.sort((a, b) => a.at - b.at);
    const next = events.shift();
    if (next !== undefined) yield next;
  }
}

function steps(frames: readonly Frame[]) {
  return frames.flatMap((after, index) => {
    const before = frames[index - 1];
    return before === undefined
      ? []
      : [
          {
            pace: (after.tick - before.tick) / (FRAME_MS / TICK_MS),
            opponent: Math.abs(after.opponent - before.opponent),
          },
        ];
  });
}

test("the other player's paddle glides into place when their late inputs arrive", () => {
  const moves = steps(playMatch());
  expect(moves.length).toBeGreaterThan(500);
  const worst = Math.max(...moves.map((move) => move.opponent));
  expect(worst).toBeLessThan(PADDLE_STEP_PER_FRAME * 3);
});

test('my own court plays at an even pace while the input lead adjusts', () => {
  const moves = steps(playMatch());
  const worst = Math.max(...moves.map((move) => Math.abs(move.pace - 1)));
  expect(worst).toBeLessThan(0.12);
});
