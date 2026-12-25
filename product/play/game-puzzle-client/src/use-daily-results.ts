import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMyId } from '@product/auth-client/use-current-user';
import type { DailyResultRow } from '@product/game-puzzle-daily-shared/daily-results';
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
