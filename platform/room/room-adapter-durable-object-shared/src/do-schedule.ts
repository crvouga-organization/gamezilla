import { assert } from '@platform/assert-shared/singleton';
import type { Clock } from '@platform/clock-shared/types';
import type {
  RoomEffectContext,
  RoomEffectHandler,
} from '@platform/room-shared/handler';
import {
  createScheduleEffectHandler,
  fireDueSchedules,
  ScheduleRuntime,
} from '@platform/room-shared/schedule-runtime';
import type { RoomModuleName } from '@platform/room-shared/types';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { roomDoKeyNs } from './storage-keys';
import type { DurableObjectKvStorage } from './types';

export const ALARM_RETRY_AT_LEAST_MS = 1_000;
export const ALARM_RETRY_AT_MOST_MS = 60 * 60 * 1_000;
const ALARM_RETRY_UNKNOWN_MS = 60_000;

export class DoAlarmHub {
  private readonly neededByModule = new Map<string, number>();
  private armedAt: number | null | undefined;
  private ringing = false;
  private writes: Promise<void> = Promise.resolve();

  constructor(
    private readonly storage: DurableObjectKvStorage,
    private readonly clock: Clock
  ) {}

  async need(moduleName: string, at: number | null): Promise<void> {
    assert.nonEmptyString(
      moduleName,
      'DO alarm hub moduleName must be non-empty'
    );
    if (at === null) {
      this.neededByModule.delete(moduleName);
      return;
    }
    assert.integer(at, 'DO alarm timestamp must be an integer');
    this.neededByModule.set(moduleName, at);
    if (!this.ringing) await this.arm(() => this.earliestNeeded());
  }

  hasNeeded(moduleName: string): boolean {
    assert.nonEmptyString(
      moduleName,
      'DO alarm hub moduleName must be non-empty'
    );
    return this.neededByModule.has(moduleName);
  }

  forget(moduleName: string): void {
    assert.nonEmptyString(moduleName, 'a room with a name is forgotten');
    this.neededByModule.delete(moduleName);
    this.armedAt = undefined;
  }

  async ring(work: () => Promise<void>): Promise<void> {
    assert.ok(!this.ringing, 'a DO alarm rings once at a time');
    this.armedAt = null;
    this.ringing = true;
    const failed = await work().then(
      () => false,
      () => true
    );
    this.ringing = false;
    await this.arm(() => (failed ? this.retryAt() : this.earliestNeeded()));
  }

  private earliestNeeded(): number | null {
    const needed = [...this.neededByModule.values()];
    return needed.length === 0 ? null : Math.min(...needed);
  }

  private retryAt(): number {
    const now = this.clock.now();
    const due = this.earliestNeeded();
    const late = due === null || due > now ? ALARM_RETRY_UNKNOWN_MS : now - due;
    return Math.ceil(
      now +
        Math.min(
          ALARM_RETRY_AT_MOST_MS,
          Math.max(ALARM_RETRY_AT_LEAST_MS, late)
        )
    );
  }

  private arm(wanted: () => number | null): Promise<void> {
    const write = this.writes.then(async () => {
      const at = wanted();
      if (at === null) return;
      assert.integer(at, 'a DO alarm rings at a whole millisecond');
      if (this.armedAt === undefined)
        this.armedAt = (await this.storage.getAlarm?.()) ?? null;
      if (this.armedAt !== null && this.armedAt <= at) return;
      this.armedAt = undefined;
      await this.storage.setAlarm?.(at);
      this.armedAt = at;
    });
    this.writes = write.catch(() => undefined);
    return write;
  }
}

export type DoModuleSchedule = {
  readonly handler: RoomEffectHandler;
  readonly fireDue: () => Promise<void>;
  readonly forget: () => Promise<void>;
};

export function openDoModuleSchedule(args: {
  readonly moduleName: RoomModuleName;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly hub: DoAlarmHub;
  readonly storage: Pick<DurableObjectKvStorage, 'get' | 'put'>;
  readonly topic: string;
  readonly injectCommand: RoomEffectContext['injectCommand'];
}): DoModuleSchedule {
  const { clock, createId, hub, injectCommand, storage, topic } = args;
  const moduleName = String(args.moduleName);
  const topicKey = roomDoKeyNs(args.moduleName).topic;
  let isTopicNoted = false;
  const noteTopic = async (): Promise<void> => {
    if (isTopicNoted) return;
    if ((await storage.get<string>(topicKey)) !== topic)
      await storage.put(topicKey, topic);
    isTopicNoted = true;
  };
  const runtime = new ScheduleRuntime({
    arm: async (at) => {
      if (at !== null) await noteTopic();
      await hub.need(moduleName, at);
    },
  });
  return {
    forget: async () => {
      isTopicNoted = false;
      await runtime.replaceAll([]);
      hub.forget(moduleName);
    },
    handler: createScheduleEffectHandler({ runtime, createId }),
    fireDue: () =>
      fireDueSchedules({
        runtime,
        createId,
        ctx: { topic, clock, now: clock.now(), injectCommand },
      }),
  };
}
