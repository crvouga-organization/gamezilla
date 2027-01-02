import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  ALARM_RETRY_AT_LEAST_MS,
  ALARM_RETRY_AT_MOST_MS,
  DoAlarmHub,
} from '@platform/room-adapter-durable-object-shared/do-schedule';
import { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import { RoomServer } from '@platform/room-server/room-server';
import {
  ROOM_SCHEDULER_IDENTITY,
  ScheduleEffect,
} from '@platform/room-shared/builtin';
import { defineRoom } from '@platform/room-shared/module';
import {
  createScheduleEffectHandler,
  ScheduleRuntime,
} from '@platform/room-shared/schedule-runtime';
import fc from 'fast-check';
import { AlarmKv } from './alarm-kv';

function hubOn(kv: AlarmKv, startMs = 0) {
  const { clock } = createHarnessClock({ startMs });
  return { hub: new DoAlarmHub(kv, clock), clock };
}

async function nothingDue(): Promise<void> {}

async function ringAndReadAlarm(
  hub: DoAlarmHub,
  kv: AlarmKv
): Promise<number | null> {
  kv.alarm = null;
  await hub.ring(nothingDue);
  return kv.getAlarm();
}

// regression: do-alarm-ignores-unloaded-module-schedules
test('a module that needs a later wake, or none, never pushes back the wake another module set before the object restarted', async () => {
  const kv = new AlarmKv();
  kv.alarm = 5_000;
  const { hub: restarted } = hubOn(kv);

  await restarted.need('clocks', 9_000);
  expect(kv.alarm).toBe(5_000);

  await restarted.need('clocks', null);
  expect(kv.alarm).toBe(5_000);
});

test('a wake that comes after the one already set costs no write', async () => {
  const kv = new AlarmKv();
  const { hub } = hubOn(kv);
  await hub.need('clocks', 5_000);
  for (let later = 6_000; later < 20_000; later += 500)
    await hub.need('clocks', later);
  await hub.need('clocks', null);
  expect(kv.rowsWritten).toBe(1);
  expect(kv.alarm).toBe(5_000);
});

test('an alarm that rang before anything was due is set again for the next wake', async () => {
  const kv = new AlarmKv();
  const { hub } = hubOn(kv);
  await hub.need('clocks', 5_000);
  await hub.need('clocks', 9_000);
  expect(await ringAndReadAlarm(hub, kv)).toBe(9_000);
  await hub.need('clocks', null);
  expect(await ringAndReadAlarm(hub, kv)).toBeNull();
});

type Step =
  | { readonly kind: 'need'; readonly module: string; readonly at: number }
  | { readonly kind: 'free'; readonly module: string }
  | { readonly kind: 'ring' }
  | { readonly kind: 'restart' };

const moduleNames = fc.constantFrom('clocks', 'bots', 'absence');

const steps: fc.Arbitrary<Step[]> = fc.array(
  fc.oneof(
    fc.record({
      kind: fc.constant('need' as const),
      module: moduleNames,
      at: fc.integer({ min: 1, max: 1_000_000 }),
    }),
    fc.record({ kind: fc.constant('free' as const), module: moduleNames }),
    fc.constant({ kind: 'ring' as const }),
    fc.constant({ kind: 'restart' as const })
  ),
  { maxLength: 24 }
);

test('the alarm never comes later than the earliest wake any module needs, whatever was needed before', async () => {
  await assertProperty(
    'alarm covers every needed wake',
    fc.asyncProperty(steps, async (taken) => {
      const kv = new AlarmKv();
      const needed = new Map<string, number>();
      let { hub } = hubOn(kv);
      for (const step of taken) {
        if (step.kind === 'need') {
          needed.set(step.module, step.at);
          await hub.need(step.module, step.at);
        } else if (step.kind === 'free') {
          needed.delete(step.module);
          await hub.need(step.module, null);
        } else if (step.kind === 'ring') {
          await ringAndReadAlarm(hub, kv);
        } else {
          ({ hub } = hubOn(kv));
          for (const [name, at] of needed) await hub.need(name, at);
        }
        if (needed.size > 0)
          expect(kv.alarm ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(
            Math.min(...needed.values())
          );
      }
    })
  );
});

test('overlapping module opens keep the earliest wake', async () => {
  const kv = new AlarmKv();
  const { hub } = hubOn(kv);
  await Promise.all([hub.need('clocks', 90), hub.need('bots', 5)]);
  expect(kv.alarm).toBe(5);
});

test('a delayed clock write cannot overwrite an earlier bot alarm from another module', async () => {
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const kv = new AlarmKv();
  kv.setAlarm = async (at) => {
    if (at === 90) {
      started.resolve();
      await finish.promise;
    }
    kv.alarm = at;
  };
  const { hub } = hubOn(kv);
  const first = hub.need('clocks', 90);
  await started.promise;
  const second = hub.need('bots', 5);
  finish.resolve();
  await Promise.all([first, second]);
  expect(kv.alarm).toBe(5);
});

test('an interrupted alarm write reports failure and leaves subsequent writes retryable', async () => {
  const kv = new AlarmKv();
  let fail = true;
  kv.setAlarm = async (at) => {
    if (fail) throw new Error('alarm write rejected');
    kv.alarm = at;
  };
  const { hub } = hubOn(kv);
  await expect(hub.need('clocks', 5)).rejects.toThrow('alarm write rejected');
  fail = false;
  await hub.need('bots', 90);
  expect(kv.alarm).toBe(5);
});

test('a wake needed while the alarm rings is set once the ringing is over', async () => {
  const kv = new AlarmKv();
  const { hub } = hubOn(kv);
  await hub.ring(async () => {
    await hub.need('bots', 7_000);
    await hub.need('clocks', 4_000);
    await hub.need('bots', 5_000);
  });
  expect(kv.alarm).toBe(4_000);
  expect(kv.rowsWritten).toBe(1);
});

// regression: a-timer-that-keeps-failing-rings-without-a-pause
test('a timer that keeps failing is tried again after ever longer waits, at most an hour', async () => {
  const kv = new AlarmKv();
  const { hub, clock } = hubOn(kv, 100_000);
  await hub.need('bots', 100_000);
  const waits: number[] = [];
  for (let attempt = 0; attempt < 16; attempt += 1) {
    kv.alarm = null;
    await hub.ring(async () => {
      await hub.need('bots', 100_000);
      throw new Error('no legal move');
    });
    const wait = Number(kv.alarm) - clock.now();
    waits.push(wait);
    clock.advance(wait);
  }
  expect(waits[0]).toBe(ALARM_RETRY_AT_LEAST_MS);
  for (const [index, wait] of waits.entries()) {
    const before = waits[index - 1];
    if (index < 2 || before === undefined) continue;
    expect(wait).toBe(Math.min(before * 2, ALARM_RETRY_AT_MOST_MS));
  }
  expect(waits.at(-1)).toBe(ALARM_RETRY_AT_MOST_MS);
});

test('a ring that fails before any wake is known is tried again after a minute', async () => {
  const kv = new AlarmKv();
  const { hub } = hubOn(kv, 100_000);
  await hub.ring(async () => {
    throw new Error('the room could not be read');
  });
  expect(kv.alarm).toBe(160_000);
});

async function openScheduleOnlyRoom(kv: AlarmKv) {
  const ns = createMessageNamespace('lazy-wake');
  const Rearm = ns('rearm', isPlainRecord);
  const { clock } = hubOn(kv, 1_000);
  const hub = new DoAlarmHub(kv, clock);
  const runtime = new ScheduleRuntime({ arm: (at) => hub.need('clocks', at) });
  const storage = new InMemoryRoomStorage();
  const module = defineRoom({
    name: 'clocks',
    initial: () => ({}),
    decide: (_state, command) =>
      Rearm.is(command.payload)
        ? {
            ok: true,
            events: [],
            effects: [
              ScheduleEffect({
                id: 'clocks:deadline',
                at: Number(command.payload.payload['at']),
                payload: Rearm({ at: 0 }),
              }),
            ],
          }
        : { ok: true, events: [] },
    reduce: (state) => state,
  });
  const server = new RoomServer({
    topic: 'clocks:test',
    module,
    storage,
    clock,
    effectHandlers: [
      createScheduleEffectHandler({ runtime, createId: () => 'id-1' }),
    ],
  });
  await server.ready;
  return { server, storage, Rearm };
}

test('a schedule-only injected command re-arms the DO alarm with zero log writes', async () => {
  const kv = new AlarmKv();
  const { server, storage, Rearm } = await openScheduleOnlyRoom(kv);
  try {
    await server.injectCommand({
      id: 'rearm-1',
      identity: ROOM_SCHEDULER_IDENTITY,
      payload: Rearm({ at: 9_000 }),
    });
    expect(await storage.getLastSeq('clocks:test')).toBe(0);
    expect(kv.alarm).toBe(9_000);
    expect(kv.rowsWritten).toBe(1);
    await server.injectCommand({
      id: 'rearm-2',
      identity: ROOM_SCHEDULER_IDENTITY,
      payload: Rearm({ at: 15_000 }),
    });
    expect(await storage.getLastSeq('clocks:test')).toBe(0);
    expect(kv.alarm).toBe(9_000);
    expect(kv.rowsWritten).toBe(1);
  } finally {
    server.dispose();
  }
});

test('hasNeeded tracks active module schedules and clears on forget', async () => {
  const kv = new AlarmKv();
  const { hub } = hubOn(kv);
  expect(hub.hasNeeded('clocks')).toBe(false);
  await hub.need('clocks', 5_000);
  await hub.need('bots', 9_000);
  expect(hub.hasNeeded('clocks')).toBe(true);
  expect(hub.hasNeeded('bots')).toBe(true);

  hub.forget('clocks');
  expect(hub.hasNeeded('clocks')).toBe(false);
  expect(hub.hasNeeded('bots')).toBe(true);

  await hub.need('bots', null);
  expect(hub.hasNeeded('bots')).toBe(false);
});
