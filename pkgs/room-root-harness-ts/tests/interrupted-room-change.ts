import type { SystemScript } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import {
  pendingRoomChangeIds,
  stopAsRoomChangeCounts,
} from '@pkgs/room-root-harness-ts/commit-recovery';
import type { RoomHarness } from '@pkgs/room-root-harness-ts/harness';
import { clientIds } from '@pkgs/room-root-harness-ts/observations';
import {
  dispatch,
  pauseNetwork,
} from '@pkgs/room-root-harness-ts/room-actions';
import type { RoomCommandPayload } from '@pkgs/room-root-shared-ts/types';

export async function interruptedRoomChange(
  s: SystemScript<RoomHarness>,
  person: string,
  payload: RoomCommandPayload
): Promise<void> {
  for (const id of await s.read(clientIds)) await s.apply(pauseNetwork, id);
  const before = new Set(await s.read(pendingRoomChangeIds, person));
  await s.apply(dispatch, { clientId: person, payload });
  const id = (await s.read(pendingRoomChangeIds, person)).find(
    (queued) => !before.has(queued)
  );
  if (id === undefined) throw new Error('The room change did not queue');
  await s.apply(stopAsRoomChangeCounts, { person, id, payload });
}
