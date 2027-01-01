import sql, { type Sql } from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { TopicMapEntry } from '@platform/sync-engine-shared/topic-map';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';
import { hasErasedMatchHistorySeat } from '@product/match-history-shared/match-history-tables';
import * as z from 'zod';

export const FINISHED_SESSIONS_PAGE = 50;
export const FINISHED_SESSIONS_START = {
  beforeAt: '9999-12-31T23:59:59.999Z',
  beforeId: '',
} as const;

export type FinishedSessionRow = {
  readonly id: string;
  readonly space_id: string;
  readonly ended_at: string;
  readonly record: string | null;
};

function seatedColumns(row: Readonly<Record<string, unknown>>): string[] {
  return GAME_SIDES.flatMap((side) => {
    const person = row[`${side}_id`];
    return typeof person === 'string' && !person.startsWith('deleted:')
      ? [person]
      : [];
  });
}

export const FINISHED_SESSIONS_TOPIC_MAP = {
  game_finished_sessions: {
    topics: (row: Readonly<Record<string, unknown>>) =>
      seatedColumns(row).map((person) => `user:${person}`),
    reachesBehindBookmarks: (row: Readonly<Record<string, unknown>>) =>
      GAME_SIDES.some((side) =>
        String(row[`${side}_id`] ?? '').startsWith('deleted:')
      ) || hasErasedMatchHistorySeat(row['meta']),
  } satisfies TopicMapEntry,
} as const;

export function seatedIn(person: string): Sql<unknown> {
  return sql`(white_id = ${person} OR black_id = ${person} OR red_id = ${person} OR blue_id = ${person})`;
}

const finishedSessionsParams = z.object({
  gameId: z.string().min(1).max(128),
  beforeAt: z.iso.datetime(),
  beforeId: z.string().max(512),
});

export type FinishedSessionsCursor = Omit<
  z.infer<typeof finishedSessionsParams>,
  'gameId'
>;

export function heldFinishedSessions(
  person: string,
  gameId: string,
  count: number
): Sql<FinishedSessionRow> {
  return sql<FinishedSessionRow>`SELECT id, space_id, ended_at, record
    FROM game_finished_sessions
    WHERE ${seatedIn(person)} AND game_id = ${gameId} AND deleted_at IS NULL
    ORDER BY ended_at DESC, id DESC LIMIT ${count}`;
}

export const finishedSessionsQuery = defineQuery({
  hydrates: ['game_finished_sessions'],
  name: 'finishedGameSessions',
  changesWith: 'owner',
  params: finishedSessionsParams,
  sampleParams: { gameId: 'game-sample', ...FINISHED_SESSIONS_START },
  limit: FINISHED_SESSIONS_PAGE,
  async run({ db, env }, { gameId, beforeAt, beforeId }) {
    const { decodeFriendSessionRowsAsync, friendSessionsPageSql } =
      await import('@product/match-history-shared/match-history-query-sql');
    const rows = await db.query(
      friendSessionsPageSql(env.actorId, gameId, { beforeAt, beforeId })
    );
    return {
      game_finished_sessions: await decodeFriendSessionRowsAsync(
        rows.slice(0, FINISHED_SESSIONS_PAGE)
      ),
    };
  },
});
