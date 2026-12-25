import { useAuth } from '@libs/auth-client-ts/auth-client-provider';
import {
  ACCOUNT_PROOF_MAX_AGE_MS,
  decidePrivacyAccess,
} from '@libs/permissions-shared-ts/privacy-permission';
import { createTimedValue, useClock } from '@pkgs/clock-client-ts/solid';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';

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
