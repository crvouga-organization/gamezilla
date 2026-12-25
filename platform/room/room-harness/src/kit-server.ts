import { RoomServer } from '@pkgs/room-root-server-ts/room-server';
import type { createTimerScheduleStack } from '@pkgs/room-root-shared-ts/timer-schedule-stack';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomState,
} from '@pkgs/room-root-shared-ts/types';
import type { RoomHarnessServerPorts } from './api';
import { scheduledCommandSink } from './command-views';
import type { RoomKernel } from './room-kernel';

export type BoundSchedule = ReturnType<typeof createTimerScheduleStack>;

export function bindScheduleInjectFor<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(schedule: BoundSchedule): (server: RoomServer<S, C, E, string>) => void {
  return (s) => {
    const sink = scheduledCommandSink(s);
    schedule.bindInject((cmd) => sink.injectCommand(cmd));
  };
}

export function createKitServer<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(args: {
  readonly topic: string;
  readonly module: RoomKernel<S, C, E>['module'];
  readonly storage: RoomKernel<S, C, E>['storage'];
  readonly clock: RoomKernel<S, C, E>['clock'];
  readonly timers: RoomKernel<S, C, E>['timers'];
  readonly handler: BoundSchedule['handler'];
  readonly authorize: RoomHarnessServerPorts<S, C, E>['authorize'];
}): RoomServer<S, C, E, string> {
  return new RoomServer<S, C, E, string>({
    topic: args.topic,
    module: args.module,
    storage: args.storage,
    clock: args.clock,
    timers: args.timers,
    effectHandlers: [args.handler],
    ...(args.authorize === undefined ? {} : { authorize: args.authorize }),
  });
}
