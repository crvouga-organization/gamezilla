import { assert } from '@platform/assert-shared/singleton';

export type SpaceCloseReason = 'other-users' | 'unsaved-progress';

export type SpaceCloseRisk = {
  readonly safe: boolean;
  readonly kicksOtherUsers: boolean;
  readonly otherUserCount: number;
  readonly hasUnsavedProgress: boolean;
  readonly heldGameId: string | null;
  readonly reasons: readonly SpaceCloseReason[];
};

export type SpaceCloseRiskInput = {
  readonly isHost: boolean;
  readonly otherPresentMemberIds: readonly string[];
  readonly heldGameId: string | null;
  readonly hasActiveLesson?: boolean | undefined;
  readonly hasUnconfirmedChanges?: boolean | undefined;
};

export function evaluateSpaceCloseRisk(
  input: SpaceCloseRiskInput
): SpaceCloseRisk {
  const uniqueOthers = new Set(
    input.otherPresentMemberIds.filter((id) => id.length > 0)
  );
  const otherUserCount = input.isHost ? uniqueOthers.size : 0;
  const kicksOtherUsers = otherUserCount > 0;
  const hasUnsavedProgress =
    input.heldGameId !== null ||
    input.hasActiveLesson === true ||
    input.hasUnconfirmedChanges === true;
  const reasons: SpaceCloseReason[] = [];
  if (kicksOtherUsers) reasons.push('other-users');
  if (hasUnsavedProgress) reasons.push('unsaved-progress');
  const safe = reasons.length === 0;
  assert.ok(
    safe === (!kicksOtherUsers && !hasUnsavedProgress),
    'space close safety must agree with both loss conditions'
  );
  return {
    safe,
    kicksOtherUsers,
    otherUserCount,
    hasUnsavedProgress,
    heldGameId: input.heldGameId,
    reasons,
  };
}

export const DEFAULT_IDLE_AUTO_CLOSE_MS = 10 * 60_000;

export type IdleAutoCloseInput = {
  readonly risk: SpaceCloseRisk;
  readonly lastActivityMs: number;
  readonly nowMs: number;
  readonly previewSubscribed?: boolean | undefined;
  readonly idleThresholdMs?: number | undefined;
};

export function nextIdleAutoCloseAt(input: IdleAutoCloseInput): number | null {
  if (!input.risk.safe) return null;
  if (input.previewSubscribed === true) return null;
  const threshold = input.idleThresholdMs ?? DEFAULT_IDLE_AUTO_CLOSE_MS;
  assert.ok(
    Number.isFinite(threshold) && threshold > 0,
    'idle auto-close threshold must be positive'
  );
  return input.lastActivityMs + threshold;
}

export function canAutoCloseIdleSpace(input: IdleAutoCloseInput): boolean {
  const closeAt = nextIdleAutoCloseAt(input);
  return closeAt !== null && input.nowMs >= closeAt;
}
