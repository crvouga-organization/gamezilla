import { deferredModule } from '@platform/async-client/deferred-component';
import { useClock } from '@platform/clock-client/solid';
import { useKvOptional } from '@platform/kv-client/solid';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useHostingInvite } from '@product/app-module-client/hosting-invite-slot';
import { useMyDeviceId } from '@product/auth-client/use-current-user';
import { changeWhereItLives } from '@product/solo-spaces-client/solo-space-list';
import { spaceDeviceClientId } from '@product/spaces-device-shared/space-presence-client-id';
import { untrack } from 'solid-js';
import {
  useOptionalLocalSoloSpaces,
  usePromoteSoloSpace,
} from './local-solo-spaces';
import { useOptionalSpaceOpenRooms } from './space-open-rooms-store';

const STOP_SPACE_MUTATION = deferredModule(
  () => import('@product/spaces-shared/stop-space-mutation')
);
const SOLO_SPACE_ACTIONS = deferredModule(
  () => import('./local-solo-space-actions')
);

export function useStopSpace() {
  const mutationClient = useMutationClient();
  const engine = useSyncEngine();
  const clock = useClock();
  const kv = useKvOptional() ?? null;
  const deviceId = useMyDeviceId();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const finishSharing = usePromoteSoloSpace();
  const openRooms = useOptionalSpaceOpenRooms();
  const invite = useHostingInvite();
  return async (spaceId: string) => {
    await changeWhereItLives(spaceId, {
      whileKept: localSoloSpaces?.whileKept,
      here: async () => {
        const entry = openRooms?.getEntry(spaceId) ?? null;
        const { stopLocalSoloSpace } = await SOLO_SPACE_ACTIONS.load();
        await localSoloSpaces?.markStopped(spaceId);
        await stopLocalSoloSpace({
          db: engine.db,
          kv,
          spaceId,
          localDevice: untrack(deviceId),
          viewingId:
            entry === null ? undefined : spaceDeviceClientId(entry.clientId),
          now: new Date(clock.now()).toISOString(),
        });
      },
      finishSharing: () => finishSharing(spaceId, 'stop'),
      onServer: async () => {
        const { stopSpaceMutation } = await STOP_SPACE_MUTATION.load();
        const result = await mutationClient.mutate(stopSpaceMutation, {
          spaceId,
        });
        if (!result.ok) throw new Error(result.failures[0]?.message);
      },
    });
    invite.clear();
  };
}
