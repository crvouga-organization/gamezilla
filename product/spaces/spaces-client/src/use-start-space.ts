import { deferredModule } from '@platform/async-client/deferred-component';
import { useClock } from '@platform/clock-client/solid';
import type { Decision } from '@platform/policy-shared/decision';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useCreateId } from '@platform/uuid-client/solid';
import { useHostingInvite } from '@product/app-module-client/hosting-invite-slot';
import {
  useMyAccountId,
  useMyDeviceId,
} from '@product/auth-client/use-current-user';
import { useCan, useLimitDecision } from '@product/permissions-client/use-can';
import {
  LIMIT,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import { untrack } from 'solid-js';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';
import { useSpaceAdmissionsInFlight } from './space-admissions-in-flight';
import { useHostedSpaceCount } from './use-hosted-space-count';

const START_SPACE_MUTATION = deferredModule(
  () => import('@product/spaces-shared/start-space-mutation')
);
const SOLO_SPACE_ACTIONS = deferredModule(
  () => import('./local-solo-space-actions')
);

export function preloadStartSpaceMutation(): Promise<void> {
  return Promise.all([
    START_SPACE_MUTATION.load(),
    SOLO_SPACE_ACTIONS.load(),
  ]).then(() => undefined);
}

export type StartSpaceResult =
  | { readonly kind: 'created'; readonly spaceId: string }
  | { readonly kind: 'limited'; readonly decision: Decision };

export function useStartSpace(): () => Promise<StartSpaceResult> {
  const mutationClient = useMutationClient();
  const engine = useSyncEngine();
  const clock = useClock();
  const createId = useCreateId();
  const hasAccount = useCan(PERMISSION.friendsUse);
  const accountId = useMyAccountId();
  const deviceId = useMyDeviceId();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const admissions = useSpaceAdmissionsInFlight();
  const hosted = useHostedSpaceCount();
  const invite = useHostingInvite();
  const limit = useLimitDecision(LIMIT.hostedSpaces, hosted.count);

  return async () => {
    const known = untrack(limit);
    if (!known.allowed) {
      invite.offer(known);
      return { kind: 'limited', decision: known };
    }
    const { executeStartSpace } = await SOLO_SPACE_ACTIONS.load();
    return executeStartSpace({
      spaceId: createId(),
      localSoloAccountId: untrack(hasAccount) ? untrack(accountId) : null,
      localDevice: untrack(deviceId),
      now: new Date(clock.now()).toISOString(),
      db: engine.db,
      localSoloSpaces,
      admissions,
      mutationClient,
      onLimited: invite.offer,
    });
  };
}
