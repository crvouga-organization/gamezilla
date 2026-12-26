import { expect, test } from 'bun:test';
import {
  createHarnessClock,
  type HarnessClock,
} from '@platform/clock-shared/harness-clock';
import { ScheduleEffect } from '@platform/room-shared/builtin';
import { startSpaceHostSchedules } from '@product/spaces-client/space-host-schedules';
import {
  CounterIncremented,
  CounterRoomAttr,
  Increment,
} from '@product/spaces-shared/counter';

const ROUND_TRIP_MS = 50;
const TURN_MS = 60_000;

type Turn = { readonly number: number; readonly endsAt: number };

async function promisesDone() {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
}

async function pass(clock: HarnessClock, ms: number) {
  const until = clock.now() + ms;
  for (let step = 0; step < 1_000 && clock.now() < until; step += 1) {
    await promisesDone();
    clock.set(Math.min(until, clock.nextDueAt() ?? until));
    await promisesDone();
  }
}

function hostedGame(hostAheadMs: number) {
  const { clock, timers } = createHarnessClock({ startMs: hostAheadMs });
  const listeners = new Set<() => void>();
  let turn: Turn = { number: 0, endsAt: TURN_MS };
  let shown = CounterRoomAttr.count(0);
  const sent: { readonly turn: number; readonly at: number }[] = [];
  const show = (over: boolean) => {
    shown = CounterRoomAttr.count(over ? 1 : 0);
    for (const listener of listeners) listener();
  };
  const serverTime = () => clock.now() - hostAheadMs;
  const answer = () => show(serverTime() >= turn.endsAt);
  const stop = startSpaceHostSchedules(
    {
      state: {
        read: () => shown,
        watch: (changed) => {
          listeners.add(changed);
          return () => listeners.delete(changed);
        },
      },
      command: () => {
        sent.push({ turn: turn.number, at: serverTime() });
        show(true);
        timers.setTimeout(answer, ROUND_TRIP_MS);
      },
    },
    {
      prepareLocalCommand: (_state, payload) => payload,
      recoverLocalEffects: (state) =>
        CounterRoomAttr.count.from(state) === 1
          ? []
          : [
              ScheduleEffect({
                id: 'turn-clock',
                at: turn.endsAt,
                payload: Increment({}),
              }),
            ],
    },
    { clock, timers, createId: () => 'wake', topic: 'space:hosted' }
  );
  const moved = (endsAt: number) => {
    turn = { number: turn.number + 1, endsAt };
    show(false);
  };
  return {
    sent,
    pass: (ms: number) => pass(clock, ms),
    moved,
    stop,
    over: () => CounterRoomAttr.count.from(shown) === 1,
    serverTime,
  };
}

function gaps(times: readonly number[]): readonly number[] {
  return times.slice(1).map((at, index) => at - (times[index] ?? at));
}

test('a host whose clock is right ends a turn with one command', async () => {
  const game = hostedGame(0);
  await game.pass(TURN_MS + 10_000);
  expect(game.sent).toEqual([{ turn: 0, at: TURN_MS }]);
  expect(game.over()).toBe(true);
  game.stop();
});

test('a host whose clock runs ahead asks again after growing pauses until the turn is over', async () => {
  const game = hostedGame(30_000);
  await game.pass(TURN_MS + 10_000);
  expect(game.sent[0]?.at).toBe(30_000);
  expect(gaps(game.sent.map((each) => each.at))).toEqual([
    1_000, 2_000, 4_000, 8_000, 16_000,
  ]);
  expect(game.over()).toBe(true);
  game.stop();
});

test('the pause between two attempts never exceeds a minute', async () => {
  const game = hostedGame(TURN_MS * 10);
  game.moved(TURN_MS * 10);
  await game.pass(TURN_MS * 11);
  const pauses = gaps(game.sent.map((each) => each.at));
  expect(Math.max(...pauses)).toBe(60_000);
  expect(game.sent).toHaveLength(16);
  expect(game.over()).toBe(true);
  game.stop();
});

test('the next turn is not held back by the attempts of the turn before', async () => {
  const game = hostedGame(30_000);
  await game.pass(38_000);
  expect(game.sent.map((each) => each.turn)).toEqual([0, 0, 0, 0]);
  game.moved(game.serverTime() + 30_000 + 500);
  await game.pass(600);
  expect(game.sent.at(-1)).toEqual({ turn: 1, at: 38_500 });
  game.stop();
});

test('searches survive unrelated state notifications and cancel on replacement or close', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  let refresh: () => void = () => {};
  let revision = 0;
  const sent: unknown[] = [];
  const cancelled: number[] = [];
  const fallback: number[] = [];
  const finish: Array<() => void> = [];
  const stop = startSpaceHostSchedules(
    {
      state: {
        read: () => CounterRoomAttr.count(revision),
        watch: (listener) => {
          refresh = listener;
          return () => {};
        },
      },
      command: (command) => sent.push(command),
    },
    {
      recoverLocalEffects: () => [
        ScheduleEffect({
          id: 'same',
          at: 50,
          payload: revision === 0 ? Increment({}) : CounterIncremented({}),
        }),
      ],
      prepareLocalCommand: (_state, payload, at) => {
        fallback.push(at);
        return payload;
      },
      startScheduledCommand: (_state, _payload, _at, complete) => {
        const index = finish.length;
        finish.push(() => complete(null));
        return () => cancelled.push(index);
      },
    },
    { clock, timers, createId: () => 'scheduled', topic: 'test' }
  );
  await pass(clock, 100);
  refresh();
  await pass(clock, 2000);
  expect(finish).toHaveLength(1);
  revision++;
  refresh();
  finish[0]?.();
  expect(sent).toHaveLength(0);
  await pass(clock, 100);
  expect(finish).toHaveLength(2);
  await pass(clock, 50);
  finish[1]?.();
  expect(fallback).toEqual([2100]);
  expect(sent).toEqual([CounterIncremented({})]);
  refresh();
  await pass(clock, 5000);
  stop();
  finish[2]?.();
  expect(cancelled).toEqual([0, 2]);
  expect(sent).toHaveLength(1);
});

test('immediate scheduled results send once without invoking fallback', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const sent: unknown[] = [];
  const result = CounterIncremented({});
  const stop = startSpaceHostSchedules(
    {
      state: { read: () => CounterRoomAttr.count(0), watch: () => () => {} },
      command: (command) => sent.push(command),
    },
    {
      recoverLocalEffects: () => [
        ScheduleEffect({ id: 'bot', at: 50, payload: Increment({}) }),
      ],
      prepareLocalCommand: () => {
        throw new Error('unexpected fallback');
      },
      startScheduledCommand: (_state, _payload, _at, complete) => {
        complete(result);
        return () => {};
      },
    },
    { clock, timers, createId: () => 'scheduled', topic: 'test' }
  );
  await pass(clock, 100);
  stop();
  expect(sent).toEqual([result]);
});
