import type { Decision } from '@platform/policy-shared/decision';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMyId } from '@product/auth-client/use-current-user';
import { begunGamesSql } from '@product/permissions-shared/matched-game-allowance';
import { ACTION, LIMIT } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { type UsageQuotaRow, UsageScreenView } from './usage-screen-view';
import { useLimitRead, useMatchedGameAllowance } from './use-can';
import { usePermissions } from './use-permissions';

type HostedCountRow = { readonly hosted: number | string };

function quotaRowFromDecision(decision: Decision): UsageQuotaRow {
  if (decision.limit === undefined) {
    return { remaining: null, limit: null };
  }
  const remaining = decision.allowed
    ? (decision.remaining ?? 0) + 1
    : (decision.remaining ?? 0);
  return { remaining, limit: decision.limit, resetsAtMs: decision.resetsAtMs };
}

type LedgerUsageQuota =
  | typeof ACTION.onlineGameStart
  | typeof ACTION.puzzlePlayStart
  | typeof ACTION.puzzleRatedSolve
  | typeof ACTION.puzzleHintUse;

function readLedgerQuotaRow(
  permissions: ReturnType<typeof usePermissions>,
  quota: LedgerUsageQuota
): UsageQuotaRow {
  const decision = permissions.can(quota);
  return {
    remaining: permissions.remaining(quota),
    limit: decision.limit ?? null,
    resetsAtMs: decision.resetsAtMs,
  };
}

function useUsageQuotas(me: () => string) {
  const permissions = usePermissions();
  const begunGames = createQuery(() => begunGamesSql(me()));
  const matched = useMatchedGameAllowance(() =>
    begunGames.rows().map((row) => row.created_at)
  );
  const hostedQuery = createQuery(
    () => sql<HostedCountRow>`
      SELECT COUNT(*) AS hosted
      FROM spaces
      WHERE stopped_at IS NULL AND ended_at IS NULL
        AND deleted_at IS NULL
        AND (host_member_id = ${me()} OR host_account_id = ${me()})
    `
  );
  const hostedCount = createMemo(() =>
    Number(hostedQuery.rows()[0]?.hosted ?? 0)
  );
  const hostedLimit = useLimitRead(LIMIT.hostedSpaces, hostedCount);

  const matchedGames = createMemo(() =>
    quotaRowFromDecision(matched.decision())
  );
  const onlineGames = createMemo(() =>
    readLedgerQuotaRow(permissions, ACTION.onlineGameStart)
  );
  const puzzlesPlayed = createMemo(() =>
    readLedgerQuotaRow(permissions, ACTION.puzzlePlayStart)
  );
  const ratedPuzzles = createMemo(() =>
    readLedgerQuotaRow(permissions, ACTION.puzzleRatedSolve)
  );
  const puzzleHints = createMemo(() =>
    readLedgerQuotaRow(permissions, ACTION.puzzleHintUse)
  );
  const hostedSpaces = createMemo(() => ({
    active: hostedCount(),
    limit: hostedLimit.decision().limit ?? null,
  }));
  const isLoading = (): boolean =>
    permissions.isLoading() ||
    matched.isLoading() ||
    begunGames.isLoading() ||
    hostedQuery.isLoading() ||
    hostedLimit.isLoading();

  return {
    matchedGames,
    onlineGames,
    puzzlesPlayed,
    ratedPuzzles,
    puzzleHints,
    hostedSpaces,
    isLoading,
  };
}

export function UsageScreen(): JSX.Element {
  const quotas = useUsageQuotas(useMyId());
  return (
    <UsageScreenView
      isLoading={quotas.isLoading()}
      matchedGames={quotas.matchedGames()}
      onlineGames={quotas.onlineGames()}
      puzzlesPlayed={quotas.puzzlesPlayed()}
      ratedPuzzles={quotas.ratedPuzzles()}
      puzzleHints={quotas.puzzleHints()}
      hostedSpaces={quotas.hostedSpaces()}
    />
  );
}
