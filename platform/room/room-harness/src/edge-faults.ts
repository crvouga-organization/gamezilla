import {
  createCrashArms,
  createFaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { JsonValue } from '@platform/test-runtime-shared/json';

export const ALL_ROOM_CRASH_EVENTS = [
  'afterNextWelcome',
  'afterNextCommitted',
  'afterNextCommandAck',
  'onNextScheduleWake',
] as const;

export type RoomCrashEvent = (typeof ALL_ROOM_CRASH_EVENTS)[number];

export function createRoomEdgeFaultController() {
  const recorder = createFaultRecorder();
  return {
    ...createCrashArms<RoomCrashEvent>((clientId, event, fired) =>
      recorder.visit('armCrashAt', [{ clientId, event }], fired)
    ),
    watchFaults: (...actions: string[]) =>
      recorder.watch(...(actions.length > 0 ? actions : ['armCrashAt'])),
    faultFired: (action: string, args: readonly JsonValue[]) =>
      recorder.visit(action, args, true),
  };
}

export type RoomEdgeFaultController = ReturnType<
  typeof createRoomEdgeFaultController
>;
