import {
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import {
  rankProfiles,
  type SearchHitRow,
} from '@product/local-profiles-client/profile-order';
import { loadProfileRanking } from '@product/local-profiles-client/profile-ranking';
import type { AppModeration } from '@product/moderation-shared/policy';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';

export function useRankedProfiles(
  rows: Accessor<readonly SearchHitRow[]>,
  query: Accessor<string>,
  policy: Accessor<AppModeration>,
  limit?: number
) {
  const timers = useOptionalTimers();
  const now = useOptionalFramePort()?.monotonicNow;
  const job = createMemo(() => ({
    rows: rows(),
    query: query(),
    policy: policy(),
    limit,
  }));
  const large = createMemo(() => (job().rows.length >= 64 ? job() : undefined));
  const [last, setLast] = createSignal<{
    job: ReturnType<typeof job>;
    hits: readonly UserSearchResult[];
  }>();
  createEffect(large, (current) => {
    if (!current) {
      setLast(undefined);
      return;
    }
    return loadProfileRanking(current, {
      now,
      timers,
      done: (hits) => setLast({ job: current, hits }),
    });
  });
  const results = createMemo(() => {
    const current = job();
    if (!large())
      return rankProfiles(current.rows, current.query, current.policy, limit);
    const answer = last();
    return answer?.job === current ? answer.hits : undefined;
  });
  return {
    profiles: () => results() ?? [],
    isLoading: () => results() === undefined,
  };
}
