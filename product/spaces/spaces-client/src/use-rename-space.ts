import sql from '@platform/sql-shared/sql';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { AnnounceRenamed } from '@product/spaces-shared/space-log-messages';
import { renameSpaceMutation } from '@product/spaces-shared/space-settings-mutations';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';
import { useSpaceRoomDispatch } from './use-space-room-selector';

export function useRenameSpace() {
  const mutationClient = useMutationClient();
  const engine = useSyncEngine();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const dispatch = useSpaceRoomDispatch();

  return async (spaceId: string, title: string) => {
    const saved = title.trim();
    if (localSoloSpaces?.isLocal(spaceId)) {
      const nextTitle = saved.length > 0 ? saved : null;
      await engine.db.run(sql`
        UPDATE spaces
        SET title = ${nextTitle}
        WHERE id = ${spaceId}
      `);
      await localSoloSpaces.setTitle(spaceId, nextTitle);
      if (saved.length > 0) dispatch(AnnounceRenamed({ title: saved }));
      return;
    }
    const result = await mutationClient.mutate(renameSpaceMutation, {
      spaceId,
      title,
    });
    if (!result.ok) throw new Error(result.failures[0]?.message);
    if (saved.length > 0) dispatch(AnnounceRenamed({ title: saved }));
  };
}
