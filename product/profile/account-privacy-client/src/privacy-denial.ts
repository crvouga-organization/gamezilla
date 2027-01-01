import { createSteadyMemo } from '@platform/clock-client/steady';
import { type Decision, isDecision } from '@platform/policy-shared/decision';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { MutationFailure } from '@platform/sync-engine-shared/mutations-types';
import { useAuth } from '@product/auth-client/auth-client-provider';
import { useMyId } from '@product/auth-client/use-current-user';
import { type Accessor, createSignal } from 'solid-js';

export function privacyDenial(
  failure: MutationFailure | undefined,
  action: string
): Decision | null {
  const decision = failure?.meta?.['decision'];
  if (!isDecision(decision) || decision.allowed) return null;
  if (decision.unlockRef !== undefined || decision.reason === undefined)
    return decision;
  return { ...decision, unlockRef: `${action}#${decision.reason}` };
}

type PrivacyEvidence = {
  readonly account: string;
  readonly proof: number | null;
  readonly online: boolean;
};

/** Associate the reply with the evidence that was sent. A later sign-in or
 * reconnect can arrive before the refusal. Neither should replay the action. */
export function createPrivacyRefusal(read: Accessor<PrivacyEvidence>) {
  const proof = createSteadyMemo(() => ({account: read().account, at: read().proof}));
  const connection = createSteadyMemo(() => ({account: read().account, online: read().online}));
  const [last, setLast] = createSignal<{
    decision: Decision;
    current: Accessor<boolean>;
  } | null>(null);
  return {
    denial: () => {
      const refusal = last();
      return refusal?.current() ? refusal.decision : null;
    },
    begin: () => {
      const signedIn = proof();
      const connected = connection();
      return (decision: Decision) => {
        const current = decision.reason === 'requires_connection'
          ? () => connected === connection()
          : () => signedIn === proof();
        if (current()) setLast({decision, current});
      };
    },
  };
}

export function usePrivacyRefusal() {
  const myId = useMyId();
  const auth = useAuth();
  const engine = useSyncEngine();
  return createPrivacyRefusal(() => ({
    account: myId(),
    proof: auth.session?.authenticatedAt?.getTime() ?? null,
    online: engine.status().online,
  }));
}
