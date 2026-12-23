import { useAuth } from '@product/auth-client/auth-client-provider';
import {
  ACCOUNT_PROOF_MAX_AGE_MS,
  decidePrivacyAccess,
} from '@product/permissions-shared/privacy-permission';
import { createTimedValue, useClock } from '@platform/clock-client/solid';
import type { Decision } from '@platform/permissions-shared/decision';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';

export function usePrivacyDecision(): (
  action: string,
  decision: Decision
) => Decision {
  const auth = useAuth();
  const clock = useClock();
  const engine = useSyncEngine();
  const proof = createTimedValue(
    () => auth.session?.authenticatedAt?.getTime() ?? null,
    (at, now) => {
      if (at === null || !Number.isFinite(at)) return null;
      if (at > now) return at;
      const expiry = at + ACCOUNT_PROOF_MAX_AGE_MS;
      return now < expiry ? expiry : null;
    }
  );
  return (action, decision) =>
    decidePrivacyAccess(decision, {
      action,
      connected: engine.status().online,
      authenticatedAtMs: proof(),
      nowMs: clock.now(),
    });
}
