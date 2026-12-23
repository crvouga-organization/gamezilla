import { scriptLifecycle } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import type { SystemScript } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import {
  defineParameterType,
  setWorld,
  stepsFor,
} from '@pkgs/gherkin-shared-ts/registry';
import type { RoomHarness } from '@pkgs/room-root-harness-ts/harness';
import { ROOM_TARGET, roomSetup } from '@pkgs/room-root-harness-ts/system';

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
