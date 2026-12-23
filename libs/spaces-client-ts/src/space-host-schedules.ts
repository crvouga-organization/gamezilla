import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import { ScheduleEffect } from '@pkgs/room-root-shared-ts/builtin';
import type { PendingSchedule } from '@pkgs/room-root-shared-ts/schedule-runtime';
import { createTimerScheduleStack } from '@pkgs/room-root-shared-ts/timer-schedule-stack';
import type {
  RoomCommandPayload,
  RoomState,
} from '@pkgs/room-root-shared-ts/types';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import type { SpaceRoomModule } from './space-module-context';

const FIRST_RETRY_MS = 1_000;
const LONGEST_RETRY_MS = 60_000;

type HostedRoom = {
  readonly state: {
    readonly read: () => RoomState;
    readonly watch: (changed: () => void) => () => void;
  };
  readonly command: (payload: RoomCommandPayload) => unknown;
};

type SentWake = {
  readonly at: number;
  readonly sentAt: number;
  readonly times: number;
};

function wakeRetries(clock: Clock) {
  const sent = new Map<string, SentWake>();
  const lastSent = (wake: PendingSchedule): SentWake | undefined => {
    const last = sent.get(wake.id);
    return last?.at === wake.at ? last : undefined;
  };
  return {
    dueAt: (wake: PendingSchedule): number => {
      const last = lastSent(wake);
      if (last === undefined) return wake.at;
      const wait = FIRST_RETRY_MS * 2 ** (last.times - 1);
      return last.sentAt + Math.min(LONGEST_RETRY_MS, wait);
    },
    markSent: (wake: PendingSchedule): void => {
      const times = (lastSent(wake)?.times ?? 0) + 1;
      sent.set(wake.id, { at: wake.at, sentAt: clock.now(), times });
    },
  };
}

export function startSpaceHostSchedules(
  room: HostedRoom,
  module: Pick<SpaceRoomModule, 'prepareLocalCommand' | 'recoverLocalEffects'>,
  ports: {
    clock: Clock;
    timers: Timers;
    createId: CreateId;
    topic: string;
    canControl?: () => boolean;
  }
): () => void {
  const stack = createTimerScheduleStack(ports);
  const retries = wakeRetries(ports.clock);
  let wakes: readonly PendingSchedule[] = [];
  stack.bindInject(({ payload }) => {
    if (ports.canControl?.() === false) return;
    const fired = wakes.find((wake) => wake.payload === payload);
    if (fired !== undefined) retries.markSent(fired);
    room.command(
      module.prepareLocalCommand(room.state.read(), payload, ports.clock.now())
    );
  });
  const recover = (): void => {
    wakes =
      ports.canControl?.() === false
        ? []
        : module
            .recoverLocalEffects(room.state.read())
            .flatMap((effect) =>
              ScheduleEffect.is(effect) ? [effect.payload] : []
            );
    void stack.runtime.replaceAll(
      wakes.map((wake) => ({ ...wake, at: retries.dueAt(wake) }))
    );
  };
  const unsubscribe = room.state.watch(recover);
  recover();
  return () => {
    unsubscribe();
    stack.dispose();
  };
}
