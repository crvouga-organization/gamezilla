import {
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadyMemo,
} from '@platform/clock-client/steady';
import {
  completeOrder,
  profilesAt,
  type SearchHitRow,
} from '@product/local-profiles-client/profile-order';
import { loadProfileOrder } from '@product/local-profiles-client/profile-ranking';
import type { AppModeration } from '@product/moderation-shared/policy';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import { type Accessor, createMemo, createSignal } from 'solid-js';

function rankedMatches(rows: readonly SearchHitRow[], order: Uint32Array) {
  let all: readonly UserSearchResult[] | undefined;
  return {
    length: order.length,
    at(index: number) {
      const position = order[index];
      return position === undefined ? undefined : rows[position];
    },
    profiles: () => (all ??= profilesAt(rows, order)),
  };
}

export function useRankedProfiles(
  rows: Accessor<readonly SearchHitRow[]>,
  query: Accessor<string>,
  policy: Accessor<AppModeration>,
  limit?: number
) {
  const timers = useOptionalTimers();
  const now = useOptionalFramePort()?.monotonicNow;
  const job = createSteadyMemo(() => ({
    rows: rows(),
    query: query(),
    policy: policy(),
    limit,
  }));
  const large = createMemo(() => (job().rows.length >= 64 ? job() : undefined));
  const [last, setLast] = createSignal<{
    job: ReturnType<typeof job>;
    order: Uint32Array;
  }>();
  createSteadyEffect(large, (current) => {
    if (!current) {
      setLast(undefined);
      return;
    }
    return loadProfileOrder(current, {
      now,
      timers,
      done: (order) => setLast({ job: current, order }),
    });
  });
  const matches = createMemo(() => {
    const current = job();
    if (!large()) {
      const order = completeOrder(
        current.rows,
        current.query,
        current.policy,
        limit
      );
      return rankedMatches(current.rows, order);
    }
    const answer = last();
    return answer?.job === current
      ? rankedMatches(current.rows, answer.order)
      : undefined;
  });
  return {
    matches,
    profiles: () => matches()?.profiles() ?? [],
    isLoading: () => matches() === undefined,
  };
}
