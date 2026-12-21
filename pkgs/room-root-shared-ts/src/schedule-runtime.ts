import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import type { Message } from '@pkgs/message-shared-ts/message';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import {
  CancelScheduleEffect,
  ROOM_SCHEDULER_IDENTITY,
  ScheduleEffect,
} from './builtin';
import type { RoomEffectContext, RoomEffectHandler } from './handler';
import type { RoomEffect } from './types';

export type PendingSchedule = {
  readonly id: string;
  readonly at: number;
  readonly payload: Message;
};

export type ScheduleWakePort = {
  readonly arm: (at: number | null) => void | Promise<void>;
};

export class ScheduleRuntime {
  private readonly pending = new Map<string, PendingSchedule>();
  private armedAt: number | null | undefined = null;
  private wakeWrite: Promise<void> = Promise.resolve();

  constructor(private readonly wake: ScheduleWakePort) {}

  list(): readonly PendingSchedule[] {
    return [...this.pending.values()].sort(
      (a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)
    );
  }

  private earliest(): PendingSchedule | undefined {
    let best: PendingSchedule | undefined;
    for (const e of this.pending.values()) {
      if (
        best === undefined ||
        e.at < best.at ||
        (e.at === best.at && e.id < best.id)
      ) {
        best = e;
      }
    }
    return best;
  }

  get(id: string): PendingSchedule | undefined {
    return this.pending.get(id);
  }

  async upsert(entry: PendingSchedule): Promise<void> {
    this.pending.set(entry.id, entry);
    await this.rearm();
  }

  async cancel(id: string): Promise<void> {
    const removed = this.pending.delete(id);
    if (!removed && this.armedAt === this.earliestAt()) return;
    await this.rearm();
  }

  async replaceAll(entries: readonly PendingSchedule[]): Promise<void> {
    this.pending.clear();
    for (const e of entries) this.pending.set(e.id, e);
    await this.rearm();
  }

  takeDue(now: number): PendingSchedule[] {
    const due: PendingSchedule[] = [];
    for (const e of this.list()) {
      if (e.at > now) break;
      due.push(e);
      this.pending.delete(e.id);
    }
    return due;
  }

  rearm(): Promise<void> {
    assert.defined(this.wake, 'schedule runtime wake port must be defined');
    const write = () => this.writeWake();
    this.wakeWrite = this.wakeWrite.then(write, write);
    return this.wakeWrite;
  }

  private async writeWake(): Promise<void> {
    const at = this.earliestAt();
    if (at === this.armedAt) return;
    assert.ok(
      at === null || Number.isFinite(at),
      'scheduled wake timestamp must be null or finite'
    );
    this.armedAt = undefined;
    await this.wake.arm(at);
    this.armedAt = at;
  }

  earliestAt(): number | null {
    return this.earliest()?.at ?? null;
  }
}

export function createTimerWakePort(args: {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly onWake: () => void | Promise<void>;
}): ScheduleWakePort & { readonly dispose: () => void } {
  let handle: unknown = null;
  const clear = (): void => {
    if (handle !== null) {
      args.timers.clearTimeout(handle);
      handle = null;
    }
  };
  return {
    arm: (at) => {
      clear();
      if (at === null) return;
      const delay = Math.max(0, at - args.clock.now());
      handle = args.timers.setTimeout(() => {
        handle = null;
        void args.onWake();
      }, delay);
    },
    dispose: clear,
  };
}

export function createScheduleEffectHandler(args: {
  readonly runtime: ScheduleRuntime;
  readonly createId: CreateId;
}): RoomEffectHandler {
  return {
    apply: async (effect: RoomEffect, ctx: RoomEffectContext) => {
      if (ScheduleEffect.is(effect)) {
        await args.runtime.upsert({
          id: effect.payload.id,
          at: effect.payload.at,
          payload: effect.payload.payload,
        });
        return true;
      }
      if (CancelScheduleEffect.is(effect)) {
        await args.runtime.cancel(effect.payload.id);
        return true;
      }
      void ctx;
      return false;
    },
  };
}

export async function fireDueSchedules(args: {
  readonly runtime: ScheduleRuntime;
  readonly createId: CreateId;
  readonly ctx: RoomEffectContext;
}): Promise<void> {
  const due = args.runtime.takeDue(args.ctx.now);
  let injected = 0;
  try {
    await args.runtime.rearm();
    for (const entry of due) {
      await args.ctx.injectCommand({
        id: `schedule:${args.createId()}`,
        payload: entry.payload,
        identity: ROOM_SCHEDULER_IDENTITY,
      });
      injected += 1;
    }
  } catch (error) {
    const newer = args.runtime.list();
    try {
      await args.runtime.replaceAll([...due.slice(injected), ...newer]);
    } catch (wakeError) {
      throw new AggregateError(
        [error, wakeError],
        'Schedule delivery and wake restoration both failed'
      );
    }
    throw error;
  }
  await args.runtime.rearm();
}
