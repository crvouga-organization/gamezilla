import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import { useSpaceCan } from '@product/spaces-client/use-space-can';
import { useSpaceCaughtUp } from '@product/spaces-client/use-space-room-selector';
import { type Accessor, createMemo } from 'solid-js';

export function useCanLeadSpacePuzzle(): Accessor<boolean> {
  const spaceId = useSpaceRoomSessionId();
  return useSpaceCan(() => spaceId() ?? '', PERMISSION.spacesLeadPuzzle);
}

export function useIsPuzzleDriver(): Accessor<boolean> {
  const spaceId = useSpaceRoomSessionId();
  const leads = useCanLeadSpacePuzzle();
  const session = useSpaceSessionStatus();
  const caughtUp = useSpaceCaughtUp();
  return createMemo(
    () =>
      spaceId() !== null &&
      leads() &&
      !session?.readOnly &&
      !session?.checking &&
      caughtUp()
  );
}
