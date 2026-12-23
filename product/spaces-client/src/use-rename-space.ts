import { AnnounceRenamed } from '@product/spaces-shared/space-log-messages';
import { renameSpaceMutation } from '@product/spaces-shared/space-settings-mutations';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSpaceRoomDispatch } from './use-space-room-selector';

export function useRenameSpace() {
  const mutationClient = useMutationClient();
  const dispatch = useSpaceRoomDispatch();

  return async (spaceId: string, title: string) => {
    const result = await mutationClient.mutate(renameSpaceMutation, {
      spaceId,
      title,
    });
    if (!result.ok) throw new Error(result.failures[0]?.message);
    const saved = title.trim();
    if (saved.length > 0) dispatch(AnnounceRenamed({ title: saved }));
  };
}
