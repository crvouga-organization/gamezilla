import { deferredModule } from '@platform/async-client/deferred-component';
import { useClock } from '@platform/clock-client/solid';
import { type Decision, isDecision } from '@platform/policy-shared/decision';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useCreateId } from '@platform/uuid-client/solid';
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
import { useHostingInvite } from './hosting-invite';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';
import { useSpaceAdmissionsInFlight } from './space-admissions-in-flight';
import { useHostedSpaceCount } from './use-hosted-space-count';

const START_SPACE_MUTATION = deferredModule(
  () => import('@product/spaces-shared/start-space-mutation')
);
const SOLO_SPACE_ACTIONS = deferredModule(
  () => import('./local-solo-space-actions')
);

export const preloadStartSpaceMutation = START_SPACE_MUTATION.load;

export type StartSpaceResult =
  | { readonly kind: 'created'; readonly spaceId: string }
  | { readonly kind: 'limited'; readonly decision: Decision };

function denialOf(meta: unknown): Decision | null {
  if (typeof meta !== 'object' || meta === null || !('decision' in meta))
    return null;
  return isDecision(meta.decision) ? meta.decision : null;
}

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
    const known = limit();
    if (!known.allowed) {
      invite.offer(known);
      return { kind: 'limited', decision: known };
    }
    const spaceId = createId();
    const signedInAccount = untrack(accountId);
    const localDevice = untrack(deviceId);
    if (
      localSoloSpaces !== null &&
      untrack(hasAccount) &&
      signedInAccount !== null &&
      localDevice.length > 0
    ) {
      await localSoloSpaces.register(spaceId, signedInAccount);
      const { insertLocalSoloSpace } = await SOLO_SPACE_ACTIONS.load();
      await insertLocalSoloSpace({
        db: engine.db,
        spaceId,
        accountId: signedInAccount,
        deviceId: localDevice,
        now: new Date(clock.now()).toISOString(),
      });
      admissions?.recordLocalStart(spaceId);
      return { kind: 'created', spaceId };
    }
    const { startSpaceMutation } = await START_SPACE_MUTATION.load();
    const result = await mutationClient.mutate(startSpaceMutation, {
      spaceId,
    });
    if (result.ok) {
      admissions?.recordStart(spaceId, result.mutationId);
      return { kind: 'created', spaceId };
    }
    const decision = denialOf(result.failures[0]?.meta);
    if (decision !== null && !decision.allowed) {
      invite.offer(decision);
      return { kind: 'limited', decision };
    }
    throw new Error(result.failures[0]?.message);
  };
}
