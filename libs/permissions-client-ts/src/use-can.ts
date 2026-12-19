import { useMyId } from '@libs/auth-client-ts/use-current-user';
import {
  decideMatchedGameAllowance,
  type MatchedGamesLeft,
  matchedGamesLeftShown,
  rewardRows,
} from '@libs/permissions-shared-ts/matched-game-allowance';
import type {
  AppGrantKey,
  AppLimit,
} from '@libs/permissions-shared-ts/permission-catalog';
import {
  LIMIT,
  PERMISSION,
  ROLE,
} from '@libs/permissions-shared-ts/permission-catalog';
import type { UnfinishedGames } from '@libs/permissions-shared-ts/unfinished-games-permission';
import { decideUnfinishedGames } from '@libs/permissions-shared-ts/unfinished-games-permission';
import { createTimedValue } from '@pkgs/clock-client-ts/solid';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import { decide, decideLimit } from '@pkgs/permissions-shared-ts/decision';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { type Accessor, createMemo } from 'solid-js';
import type { AccessScopeAccessor } from './use-permission-subject';
import { usePermissionInputs } from './use-permission-subject';
import { usePrivacyDecision } from './use-privacy-decision';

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

export function useCanEarnMatchedGames(): Accessor<boolean> {
  const { subject } = usePermissionInputs();
  return () => subject().roles.includes(ROLE.planFree);
}

export function useMatchedGameAllowance(
  begunAt: Accessor<readonly unknown[]>
): {
  readonly decision: Accessor<Decision>;
  readonly left: Accessor<MatchedGamesLeft | null>;
  readonly isLoading: Accessor<boolean>;
} {
  const { policy, subject } = usePermissionInputs();
  const day = 86_400_000;
  const me = useMyId();
  const rewards = createQuery(() => rewardRows(me()));
  const at = createTimedValue(
    (nowMs) => ({
      startedAt: begunAt(),
      rewards: rewards.rows(),
      nowMs,
    }),
    (_, nowMs) => (Math.floor(nowMs / day) + 1) * day
  );
  return {
    decision: () => decideMatchedGameAllowance(policy(), subject(), at()),
    left: () =>
      rewards.isLoading()
        ? null
        : matchedGamesLeftShown(policy(), subject(), at()),
    isLoading: rewards.isLoading,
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
