import { scriptLifecycle } from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import {
  defineParameterType,
  setWorld,
  stepsFor,
} from '@platform/gherkin-shared/registry';
import type { RoomHarness } from '@platform/room-harness/harness';
import { ROOM_TARGET, roomSetup } from '@platform/room-harness/system';

export type RoomWorld = SystemScript<RoomHarness>;
export const { Given, When, Then } = stepsFor<RoomWorld>();

defineParameterType({
  name: 'actor',
  regexp: /Alice|Bob|Carol|Dave|Eve|White|Black/,
  transformer: (name) => name.toLowerCase(),
});

export function roomLifecycle(target: typeof ROOM_TARGET) {
  return scriptLifecycle(({ testId }) => target.open(roomSetup(testId)));
}

export function useRoomWorld(): void {
  setWorld(roomLifecycle(ROOM_TARGET));
}
