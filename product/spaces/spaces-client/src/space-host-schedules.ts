import type { Clock, Timers } from '@platform/clock-shared/types';
import { ScheduleEffect } from '@platform/room-shared/builtin';
import type { PendingSchedule } from '@platform/room-shared/schedule-runtime';
import { createTimerScheduleStack } from '@platform/room-shared/timer-schedule-stack';
import type {
  RoomCommandPayload,
  RoomState,
} from '@platform/room-shared/types';
import type { CreateId } from '@platform/uuid-shared/create-id';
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

type ScheduleModule = Pick<
  SpaceRoomModule,
  'prepareLocalCommand' | 'recoverLocalEffects' | 'startScheduledCommand'
>;
type PendingSearch = {
  readonly wake: PendingSchedule;
  readonly stop: () => void;
};

function sameWake(a: PendingSchedule, b: PendingSchedule) {
  return (
    a.id === b.id &&
    a.at === b.at &&
    JSON.stringify(a.payload) === JSON.stringify(b.payload)
  );
}

function searches(
  room: HostedRoom,
  module: ScheduleModule,
  canControl: () => boolean
) {
  const pending = new Map<string, PendingSearch>();
  const retain = (wakes: readonly PendingSchedule[]) => {
    for (const [id, search] of pending) {
      if (wakes.some((wake) => sameWake(wake, search.wake))) continue;
      pending.delete(id);
      search.stop();
    }
    return wakes.filter((wake) => !pending.has(wake.id));
  };
  function fire(wake: PendingSchedule, at: number) {
    if (pending.has(wake.id)) return;
    const { payload } = wake;
    const fallback = () =>
      module.prepareLocalCommand(room.state.read(), payload, at);
    let cancel: (() => void) | null | undefined;
    const search = { wake, stop: () => cancel?.() };
    pending.set(wake.id, search);
    cancel = module.startScheduledCommand?.(
      room.state.read(),
      payload,
      at,
      (command) => {
        if (pending.get(wake.id) !== search) return;
        pending.delete(wake.id);
        if (canControl()) room.command(command ?? fallback());
      }
    );
    if (pending.get(wake.id) !== search) cancel?.();
    else if (!cancel) {
      pending.delete(wake.id);
      room.command(fallback());
    }
  }
  return { retain, fire };
}

export function startSpaceHostSchedules(
  room: HostedRoom,
  module: ScheduleModule,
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
  const canControl = () => ports.canControl?.() !== false;
  const pending = searches(room, module, canControl);
  let wakes: readonly PendingSchedule[] = [];
  stack.bindInject(({ payload }) => {
    if (!canControl()) return;
    const fired = wakes.find((wake) => wake.payload === payload);
    if (!fired) return;
    retries.markSent(fired);
    pending.fire(fired, ports.clock.now());
  });
  const recover = (): void => {
    wakes = !canControl()
      ? []
      : module
          .recoverLocalEffects(room.state.read())
          .flatMap((effect) =>
            ScheduleEffect.is(effect) ? [effect.payload] : []
          );
    void stack.runtime.replaceAll(
      pending
        .retain(wakes)
        .map((wake) => ({ ...wake, at: retries.dueAt(wake) }))
    );
  };
  const unsubscribe = room.state.watch(recover);
  recover();
  return () => {
    unsubscribe();
    wakes = [];
    pending.retain(wakes);
    stack.dispose();
  };
}
