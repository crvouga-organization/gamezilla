import { createSteadyMemo } from '@platform/clock-client/steady';
import { type Decision, isDecision } from '@platform/policy-shared/decision';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { MutationFailure } from '@platform/sync-engine-shared/mutations-types';
import { useAuth } from '@product/auth-client/auth-client-provider';
import { useMyId } from '@product/auth-client/use-current-user';
import { type Accessor, createSignal } from 'solid-js';

export function privacyDenial(
  failure: MutationFailure | undefined,
  action: string,
  policyVersion: string
): Decision | null {
  const decision = failure?.meta?.['decision'];
  if (!isDecision(decision)) {
    const reason =
      failure?.code === 'OFFLINE' ? 'requires_connection' : failure?.code;
    if (reason !== 'requires_connection' && reason !== 'requires_recent_proof')
      return null;
    return {
      allowed: false,
      reason,
      policyVersion,
      unlockRef: `${action}#${reason}`,
    };
  }
  if (decision.allowed) return null;
  if (decision.unlockRef !== undefined || decision.reason === undefined)
    return decision;
  return { ...decision, unlockRef: `${action}#${decision.reason}` };
}

type PrivacyEvidence = {
  readonly account: string;
  readonly proof: number | null;
  readonly online: boolean;
};

export function createPrivacyRefusal(read: Accessor<PrivacyEvidence>) {
  const proof = createSteadyMemo(() => ({
    account: read().account,
    at: read().proof,
  }));
  const connection = createSteadyMemo(() => ({
    account: read().account,
    online: read().online,
  }));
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
      const attemptProof = proof();
      const attemptConnection = connection();
      return (decision: Decision) => {
        const current =
          decision.reason === 'requires_connection'
            ? () => attemptConnection === connection()
            : () => attemptProof === proof();
        if (current()) setLast({ decision, current });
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
