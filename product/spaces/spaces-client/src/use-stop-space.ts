import { useClock } from '@platform/clock-client/solid';
import { useKvOptional } from '@platform/kv-client/solid';
import type { Kv } from '@platform/kv-shared/interface';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import sql from '@platform/sql-shared/sql';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMyDeviceId } from '@product/auth-client/use-current-user';
import { stopSpaceMutation } from '@product/spaces-shared/stop-space-mutation';
import { untrack } from 'solid-js';
import { useHostingInvite } from './hosting-invite';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';
import { useOptionalSpaceOpenRooms } from './space-open-rooms-store';
import { createSpaceRoomStorage } from './space-room-storage';

async function clearLocalSoloRoomKv(
  kv: Kv,
  spaceId: string,
  viewingId: string | undefined
): Promise<void> {
  const storage = await createSpaceRoomStorage(kv, spaceId, viewingId);
  await storage.resetCommitted();
  const keys = keyValueRoomClientKeywords(spaceId, viewingId);
  await kv.zap(keys.queue);
  if (viewingId !== undefined) {
    const legacyKeys = keyValueRoomClientKeywords(spaceId);
    await kv.zap(legacyKeys.queue);
  }
}

export function useStopSpace() {
  const mutationClient = useMutationClient();
  const engine = useSyncEngine();
  const clock = useClock();
  const kv = useKvOptional() ?? null;
  const deviceId = useMyDeviceId();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const openRooms = useOptionalSpaceOpenRooms();
  const invite = useHostingInvite();
  return async (spaceId: string) => {
    if (localSoloSpaces?.isActiveLocal(spaceId)) {
      const now = new Date(clock.now()).toISOString();
      const localDevice = untrack(deviceId);
      const entry = openRooms?.getEntry(spaceId) ?? null;
      const viewingId = entry?.clientId.replace(/^away:/, '');
      await engine.db.transaction(async (tx) => {
        await tx.run(sql`
          UPDATE spaces
          SET stopped_at = CASE WHEN ended_at IS NOT NULL THEN ended_at ELSE ${now} END,
              ended_at = CASE WHEN ended_at IS NOT NULL THEN ended_at ELSE ${now} END
          WHERE id = ${spaceId} AND stopped_at IS NULL
        `);
        if (localDevice.length > 0) {
          await tx.run(sql`
            UPDATE spaces_open_sessions
            SET deleted_at = ${now}
            WHERE space_id = ${spaceId}
              AND device_id = ${localDevice}
              AND deleted_at IS NULL
          `);
        }
      });
      if (kv !== null) await clearLocalSoloRoomKv(kv, spaceId, viewingId);
      await localSoloSpaces.markStopped(spaceId);
      invite.clear();
      return;
    }
    if (localSoloSpaces?.isLocal(spaceId)) return;
    const result = await mutationClient.mutate(stopSpaceMutation, { spaceId });
    if (!result.ok) throw new Error(result.failures[0]?.message);
    invite.clear();
  };
}
