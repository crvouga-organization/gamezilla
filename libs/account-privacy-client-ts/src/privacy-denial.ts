import {
  type Decision,
  isDecision,
} from '@pkgs/permissions-shared-ts/decision';
import type { MutationFailure } from '@pkgs/sync-engine-shared-ts/mutations-types';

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
