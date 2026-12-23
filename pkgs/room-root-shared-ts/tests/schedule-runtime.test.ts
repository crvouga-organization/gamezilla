import { expect, test } from 'bun:test';
import {
  CancelScheduleEffect,
  ROOM_SCHEDULER_IDENTITY,
  ScheduleEffect,
} from '@pkgs/room-root-shared-ts/builtin';
import type { RoomEffectContext } from '@pkgs/room-root-shared-ts/handler';
import {
  createScheduleEffectHandler,
  fireDueSchedules,
  ScheduleRuntime,
} from '@pkgs/room-root-shared-ts/schedule-runtime';

function timer(id: string, at = 10) {
  return { id, at, payload: CancelScheduleEffect({ id }) };
}

function context(
  injectCommand: RoomEffectContext['injectCommand']
): RoomEffectContext {
  return { topic: 'room:1', clock: { now: () => 10 }, now: 10, injectCommand };
}

function wakeFixture() {
  const calls: (number | null)[] = [];
  let fail = false;
  const runtime = new ScheduleRuntime({
    arm: (at) => {
      calls.push(at);
      if (fail) return Promise.reject(new Error('wake unavailable'));
      return Promise.resolve();
    },
  });
  return {
    runtime,
    calls,
    setFailure: (value: boolean) => {
      fail = value;
    },
  };
}

const createId = () => 'command';

test('replaying schedule and cancellation effects retries failed wakes and targets only the matching timer', async () => {
  const { runtime, calls, setFailure } = wakeFixture();
  const handler = createScheduleEffectHandler({ runtime, createId });
  const ctx = context(() => {
    throw new Error('Unexpected command');
  });
  const add = () => handler.apply(ScheduleEffect(timer('a')), ctx);
  const cancel = () => handler.apply(CancelScheduleEffect({ id: 'a' }), ctx);
  setFailure(true);
  await expect(add()).rejects.toThrow('wake unavailable');
  setFailure(false);
  expect(await add()).toBe(true);
  expect(await add()).toBe(true);
  expect(calls).toEqual([10, 10]);
  await handler.apply(CancelScheduleEffect({ id: 'other' }), ctx);
  expect(runtime.list()).toEqual([timer('a')]);
  setFailure(true);
  await expect(cancel()).rejects.toThrow('wake unavailable');
  expect(runtime.list()).toEqual([]);
  setFailure(false);
  expect(await cancel()).toBe(true);
  expect(await cancel()).toBe(true);
  expect(calls).toEqual([10, 10, null, null]);
});

test('a failed initial disarm restores all due timers and rearms even at the previous deadline', async () => {
  const { runtime, calls, setFailure } = wakeFixture();
  const batch = [timer('a'), timer('b'), timer('c')];
  await runtime.replaceAll(batch);
  setFailure(true);
  const received: string[] = [];
  const ctx = context((command) => {
    received.push(command.id);
  });
  await expect(fireDueSchedules({ runtime, createId, ctx })).rejects.toThrow();
  expect(runtime.list()).toEqual(batch);
  expect(received).toEqual([]);
  setFailure(false);
  await runtime.rearm();
  expect(calls).toEqual([10, null, 10, 10]);
});

test('failed command and failed retry wake retain the entire undelivered batch without replacing newer timers', async () => {
  const { runtime, setFailure } = wakeFixture();
  const replacement = timer('b', 40);
  const future = timer('later', 30);
  await runtime.replaceAll([
    timer('d'),
    timer('b'),
    timer('c'),
    timer('a'),
    future,
  ]);
  const received: string[] = [];
  const ctx = context(async (command) => {
    expect(command.identity).toBe(ROOM_SCHEDULER_IDENTITY);
    if (!CancelScheduleEffect.is(command.payload))
      throw new Error('Missing timer payload');
    if (command.payload.payload.id === 'b') {
      await runtime.upsert(replacement);
      setFailure(true);
      throw new Error('command refused');
    }
    received.push(command.payload.payload.id);
  });
  await expect(fireDueSchedules({ runtime, createId, ctx })).rejects.toThrow();
  expect(runtime.list()).toEqual([timer('c'), timer('d'), future, replacement]);
  expect(received).toEqual(['a']);
  setFailure(false);
  await runtime.rearm();
  await fireDueSchedules({ runtime, createId, ctx });
  expect(received).toEqual(['a', 'c', 'd']);
  expect(runtime.list()).toEqual([future, replacement]);
});

test('overlapping alarm changes finish in order so a slow wake cannot replace the earliest timer', async () => {
  const started = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();
  const completed: number[] = [];
  const runtime = new ScheduleRuntime({
    arm: async (at) => {
      if (at === null) throw new Error('Unexpected disarm');
      if (at === 20) {
        started.resolve(undefined);
        await release.promise;
      }
      completed.push(at);
    },
  });
  const first = runtime.upsert(timer('slow', 20));
  await started.promise;
  const second = runtime.upsert(timer('urgent', 10));
  release.resolve(undefined);
  await Promise.all([first, second]);
  expect(completed).toEqual([20, 10]);
  expect(runtime.earliestAt()).toBe(10);
});

test('when command delivery alone fails its schedule is restored and the original error is reported', async () => {
  const { runtime, calls } = wakeFixture();
  await runtime.upsert(timer('a'));
  const ctx = context(() => {
    throw new Error('command refused');
  });
  await expect(fireDueSchedules({ runtime, createId, ctx })).rejects.toThrow(
    'command refused'
  );
  expect(runtime.list()).toEqual([timer('a')]);
  expect(calls).toEqual([10, null, 10]);
});
