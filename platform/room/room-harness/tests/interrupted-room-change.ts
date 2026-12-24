import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import {
  pendingRoomChangeIds,
  stopAsRoomChangeCounts,
} from '@platform/room-harness/commit-recovery';
import type { RoomHarness } from '@platform/room-harness/harness';
import { clientIds } from '@platform/room-harness/observations';
import {
  dispatch,
  pauseNetwork,
} from '@platform/room-harness/room-actions';
import type { RoomCommandPayload } from '@platform/room-shared/types';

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
