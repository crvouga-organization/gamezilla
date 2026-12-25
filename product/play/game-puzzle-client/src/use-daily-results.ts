import { useMyId } from '@libs/auth-client-ts/use-current-user';
import type { DailyResultRow } from '@libs/game-puzzle-daily-shared-ts/daily-results';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { type Accessor, createMemo } from 'solid-js';
import { useContentSubscriptions } from './use-content-subscriptions';
import { useVisibleUtcDay } from './use-visible-utc-day';

export type DailyResults = {
  readonly rows: Accessor<readonly DailyResultRow[]>;
  readonly ready: Accessor<boolean>;
};

export function useDailyResults(): DailyResults {
  const myId = useMyId();
  useContentSubscriptions(() =>
    myId().length === 0 ? [] : [{ name: 'puzzleDailyResultsOwned', params: {} }]
  );
  const { rows, isLoading } = createQuery(
    () =>
      sql<DailyResultRow>`SELECT * FROM puzzle_content_daily_results WHERE owner_id = ${myId()} AND deleted_at IS NULL ORDER BY day DESC`
  );
  return { rows, ready: () => !isLoading() };
}

export function useUtcToday(): Accessor<number | null> {
  const day = useVisibleUtcDay();
  return createMemo<number | null>((last) => day() ?? last ?? null);
}
