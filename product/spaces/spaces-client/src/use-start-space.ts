import { deferredModule } from '@platform/async-client/deferred-component';
import { type Decision, isDecision } from '@platform/policy-shared/decision';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useCreateId } from '@platform/uuid-client/solid';
import { useHostingInvite } from '@product/app-module-client/hosting-invite-slot';
import { useLimitDecision } from '@product/permissions-client/use-can';
import { LIMIT } from '@product/permissions-shared/permission-catalog';
import { untrack } from 'solid-js';
import { useSpaceAdmissionsInFlight } from './space-admissions-in-flight';
import { useHostedSpaceCount } from './use-hosted-space-count';

const START_SPACE_MUTATION = deferredModule(
  () => import('@product/spaces-shared/start-space-mutation')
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
  const createId = useCreateId();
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
    const spaceId = createId();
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
