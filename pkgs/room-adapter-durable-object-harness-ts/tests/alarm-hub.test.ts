import { expect, test } from 'bun:test';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import {
  DoAlarmHub,
  persistScheduleUpsert,
} from '@pkgs/room-adapter-durable-object-shared-ts/do-schedule';
import { AddOne } from '@pkgs/room-root-harness-ts/game-room';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import fc from 'fast-check';
import { MemoryKv } from './memory-kv';

const CLOCKS = assertRoomModuleName('clocks');
const BOTS = assertRoomModuleName('bots');
const MODULES = [CLOCKS, BOTS] as const;

class AlarmKv extends MemoryKv {
  alarm: number | null = null;

  setAlarm(ms: number): Promise<void> {
    return new Promise<void>((resolve) => {
      this.alarm = ms;

      resolve();
    });
  }

  deleteAlarm(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.alarm = null;

      resolve();
    });
  }
}

async function persisted(kv: AlarmKv, moduleName: string, at: number) {
  await persistScheduleUpsert(kv, assertRoomModuleName(moduleName), {
    id: `${moduleName}-${String(at)}`,
    at,
    payload: AddOne({}),
  });
}

// regression: do-alarm-ignores-unloaded-module-schedules
test('a module that arms a later wake, or none, never pushes back the wake another module saved before the object restarted', async () => {
  const kv = new AlarmKv();
  await persisted(kv, 'bots', 5_000);
  const restarted = new DoAlarmHub(kv, MODULES);

  await restarted.setModuleEarliest('clocks', 9_000);
  expect(kv.alarm).toBe(5_000);

  await restarted.setModuleEarliest('clocks', null);
  expect(kv.alarm).toBe(5_000);
});

test('the alarm is always the earliest wake saved by any registered module, whichever modules this instance has loaded', async () => {
  await assertProperty(
    'alarm covers every saved schedule',
    fc.asyncProperty(
      fc.array(fc.integer({ min: 1, max: 1_000_000 }), { maxLength: 4 }),
      fc.array(fc.integer({ min: 1, max: 1_000_000 }), { maxLength: 4 }),
      fc.option(fc.integer({ min: 1, max: 1_000_000 })),
      async (clockWakes, botWakes, clocksArms) => {
        const kv = new AlarmKv();
        for (const at of clockWakes) await persisted(kv, 'clocks', at);
        for (const at of botWakes) await persisted(kv, 'bots', at);
        const hub = new DoAlarmHub(kv, MODULES);
        await hub.setModuleEarliest('clocks', clocksArms);
        const due = [...botWakes, ...(clocksArms === null ? [] : [clocksArms])];
        expect(kv.alarm).toBe(due.length === 0 ? null : Math.min(...due));
      }
    )
  );
});

test('overlapping module opens keep the new bot deadline when an earlier storage snapshot was empty', async () => {
  const kv = new AlarmKv();
  const hub = new DoAlarmHub(kv, MODULES);
  await Promise.all([
    hub.setModuleEarliest('clocks', 90),
    hub.setModuleEarliest('bots', 5),
  ]);
  expect(kv.alarm).toBe(5);
  await hub.setModuleEarliest('clocks', null);
  expect(kv.alarm).toBe(5);
});

test('a delayed clock write cannot overwrite an earlier bot alarm from another module', async () => {
  const started = Promise.withResolvers<undefined>();
  const finish = Promise.withResolvers<undefined>();
  const kv = new AlarmKv();
  kv.setAlarm = async (at) => {
    if (at === 90) {
      started.resolve(undefined);
      await finish.promise;
    }
    kv.alarm = at;
  };
  const hub = new DoAlarmHub(kv, MODULES);
  const first = hub.setModuleEarliest('clocks', 90);
  await started.promise;
  const second = hub.setModuleEarliest('bots', 5);
  finish.resolve(undefined);
  await Promise.all([first, second]);
  expect(kv.alarm).toBe(5);
  await hub.setModuleEarliest('bots', null);
  expect(kv.alarm).toBe(90);
});

test('an interrupted alarm write reports failure and leaves subsequent writes retryable', async () => {
  const kv = new AlarmKv();
  let fail = true;
  kv.setAlarm = (at) =>
    new Promise<void>((resolve) => {
      if (fail) throw new Error('alarm write rejected');
      kv.alarm = at;

      resolve();
    });
  const hub = new DoAlarmHub(kv, MODULES);
  await expect(hub.setModuleEarliest('clocks', 5)).rejects.toThrow(
    'alarm write rejected'
  );
  fail = false;
  await hub.setModuleEarliest('bots', 90);
  expect(kv.alarm).toBe(5);
  await hub.setModuleEarliest('clocks', null);
  expect(kv.alarm).toBe(90);
});
