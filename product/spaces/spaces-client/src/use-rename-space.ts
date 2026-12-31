import sql from '@platform/sql-shared/sql';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { changeWhereItLives } from '@product/solo-spaces-client/solo-space-list';
import { AnnounceRenamed } from '@product/spaces-shared/space-log-messages';
import { renameSpaceMutation } from '@product/spaces-shared/space-settings-mutations';
import {
  useOptionalLocalSoloSpaces,
  usePromoteSoloSpace,
} from './local-solo-spaces';
import { useSpaceRoomDispatch } from './use-space-room-selector';

export function useRenameSpace() {
  const mutationClient = useMutationClient();
  const engine = useSyncEngine();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const finishSharing = usePromoteSoloSpace();
  const dispatch = useSpaceRoomDispatch();

  return async (spaceId: string, title: string) => {
    const saved = title.trim();
    const nextTitle = saved.length > 0 ? saved : null;
    await changeWhereItLives(spaceId, {
      whileKept: localSoloSpaces?.whileKept,
      here: async () => {
        await localSoloSpaces?.setTitle(spaceId, nextTitle);
        await engine.db.run(sql`
          UPDATE spaces
          SET title = ${nextTitle}
          WHERE id = ${spaceId}
        `);
      },
      finishSharing: () => finishSharing(spaceId, 'rename'),
      onServer: async () => {
        const result = await mutationClient.mutate(renameSpaceMutation, {
          spaceId,
          title,
        });
        if (!result.ok) throw new Error(result.failures[0]?.message);
      },
    });
    if (nextTitle !== null) dispatch(AnnounceRenamed({ title: nextTitle }));
  };
}
