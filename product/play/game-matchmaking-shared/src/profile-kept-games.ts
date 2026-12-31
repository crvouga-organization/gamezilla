import { defineQuery } from '@platform/sync-engine-shared/define-query';
import * as z from 'zod';
import {
  type MatchActivityEntry,
  type MatchRecordCounts,
  matchActivity,
  matchRecord,
  PROFILE_ACTIVITY_LIMIT,
} from './profile-match-queries';

const KEPT_GAMES = ['friends_blocks', 'game_finished_sessions'] as const;

const afterStartup = {
  params: z.object({ userId: z.string().min(1) }),
  sampleParams: { userId: 'player-sample' },
  retention: 'essential',
  entryChannel: (params: { readonly userId: string }) => [
    `user:${params.userId}`,
  ],
  sources: KEPT_GAMES,
} as const;

export const matchKeptRecord = defineQuery({
  name: 'matchKeptRecord',
  ...afterStartup,
  result: matchRecord.result,
});

export const matchKeptActivity = defineQuery({
  name: 'matchKeptActivity',
  ...afterStartup,
  result: matchActivity.result,
});

export const PROFILE_KEPT_QUERIES = [
  matchKeptRecord,
  matchKeptActivity,
] as const;

export function withKeptRecord(
  played: MatchRecordCounts,
  kept: MatchRecordCounts
): MatchRecordCounts {
  return {
    finished: played.finished + kept.finished,
    won: played.won + kept.won,
    drawn: played.drawn + kept.drawn,
  };
}

function newestFirst(a: MatchActivityEntry, b: MatchActivityEntry): number {
  if (a.startedAt !== b.startedAt) return a.startedAt > b.startedAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function withKeptActivity(
  played: readonly MatchActivityEntry[],
  kept: readonly MatchActivityEntry[]
): readonly MatchActivityEntry[] {
  return [...played, ...kept]
    .sort(newestFirst)
    .slice(0, PROFILE_ACTIVITY_LIMIT);
}
