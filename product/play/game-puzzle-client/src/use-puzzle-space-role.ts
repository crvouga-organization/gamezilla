import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import { useSpaceCan } from '@product/spaces-client/use-space-can';
import { useSpaceRoomStatusField } from '@product/spaces-client/use-space-room-selector';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { type Accessor, createMemo } from 'solid-js';

export function useCanLeadSpacePuzzle(): Accessor<boolean> {
  const spaceId = useSpaceRoomSessionId();
  return useSpaceCan(() => spaceId() ?? '', PERMISSION.spacesLeadPuzzle);
}

export function useIsPuzzleDriver(): Accessor<boolean> {
  const spaceId = useSpaceRoomSessionId();
  const leads = useCanLeadSpacePuzzle();
  const session = useSpaceSessionStatus();
  const synced = useSpaceRoomStatusField('isSynced');
  const engine = useSyncEngine();
  return createMemo(
    () =>
      spaceId() !== null &&
      leads() &&
      !session?.readOnly &&
      !session?.checking &&
      (!engine.status().online || synced())
  );
}
