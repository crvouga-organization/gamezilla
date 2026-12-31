import { createDisplayTimedValue } from '@platform/clock-client/display-refresh';
import { createTimedValue } from '@platform/clock-client/solid';
import type { Decision } from '@platform/policy-shared/decision';
import { decide, decideLimit } from '@platform/policy-shared/decision';
import {
  decideMatchedGameAllowance,
  type MatchedGamesLeft,
  matchedGamesLeftShown,
} from '@product/permissions-shared/matched-game-allowance';
import type {
  AppGrantKey,
  AppLimit,
  AppQuota,
} from '@product/permissions-shared/permission-catalog';
import {
  LIMIT,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import type { UnfinishedGames } from '@product/permissions-shared/unfinished-games-permission';
import { decideUnfinishedGames } from '@product/permissions-shared/unfinished-games-permission';
import { type Accessor, createMemo } from 'solid-js';
import type { AccessScopeAccessor } from './use-permission-subject';
import { usePermissionInputs } from './use-permission-subject';
import type { Permissions } from './use-permissions';
import { usePrivacyDecision } from './use-privacy-decision';

const DAY_MS = 86_400_000;

export function useLimitRead(
  key: AppLimit,
  used: Accessor<number>
): {
  readonly decision: Accessor<Decision>;
  readonly isLoading: Accessor<boolean>;
} {
  const { policy, subject, isLoading } = usePermissionInputs();
  return {
    decision: () => decideLimit(policy(), subject(), key, used()),
    isLoading,
  };
}

export function useLimitDecision(
  key: AppLimit,
  used: Accessor<number>
): Accessor<Decision> {
  return useLimitRead(key, used).decision;
}

export function useUnfinishedGamesDecision(
  held: Accessor<UnfinishedGames>
): Accessor<Decision> {
  const limit = useLimitDecision(
    LIMIT.unfinishedMultiplayerGames,
    () => held().multiplayer
  );
  return () => decideUnfinishedGames(limit(), held().gameSessions);
}

export function useMatchedGameAllowance(
  begunAt: Accessor<readonly unknown[]>
): {
  readonly decision: Accessor<Decision>;
  readonly isLoading: Accessor<boolean>;
  readonly left: Accessor<MatchedGamesLeft | null>;
} {
  const { policy, subject, isLoading } = usePermissionInputs();
  const at = createTimedValue(
    (nowMs) => ({
      startedAt: begunAt(),
      nowMs,
    }),
    (_, nowMs) => (Math.floor(nowMs / DAY_MS) + 1) * DAY_MS
  );
  return {
    isLoading,
    decision: () => decideMatchedGameAllowance(policy(), subject(), at()),
    left: () => matchedGamesLeftShown(policy(), subject(), at()),
  };
}

export function useDecision(
  key: AppGrantKey,
  scope?: AccessScopeAccessor
): Accessor<Decision> {
  return useDecisionRead(key, scope).decision;
}

export function useDecisionRead(key: AppGrantKey, scope?: AccessScopeAccessor) {
  const { policy, subject, isLoading } = usePermissionInputs(scope);
  const privacyDecision =
    key === PERMISSION.profileDeleteAccount ||
    key === PERMISSION.profileExportData
      ? usePrivacyDecision()
      : null;
  const read = () => {
    const decision = decide(policy(), subject(), key);
    return privacyDecision === null ? decision : privacyDecision(key, decision);
  };
  return { decision: read, isLoading };
}

export function useCan(
  key: AppGrantKey,
  scope?: AccessScopeAccessor
): Accessor<boolean> {
  const decision = useDecision(key, scope);
  return createMemo(() => decision().allowed);
}

export function useOffered(
  key: AppGrantKey,
  scope?: AccessScopeAccessor
): Accessor<boolean> {
  const decision = useDecision(key, scope);
  return createMemo(
    () => decision().allowed || decision().unlockRef !== undefined
  );
}

type QuotaShown = {
  readonly remaining: number | null;
  readonly decision: Decision;
};

export function useQuotaShown(
  permissions: Pick<Permissions, 'can' | 'remaining'>,
  quota: AppQuota
): Accessor<QuotaShown> {
  return createDisplayTimedValue(
    () => ({
      remaining: permissions.remaining(quota),
      decision: permissions.can(quota),
    }),
    ({ decision }) => decision.resetsAtMs ?? null
  );
}
