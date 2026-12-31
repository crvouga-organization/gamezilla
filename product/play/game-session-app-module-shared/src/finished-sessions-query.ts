import sql, { type Sql } from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { TopicMapEntry } from '@platform/sync-engine-shared/topic-map';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';
import {
  MATCH_HISTORY_META,
  META_CODES,
} from '@product/match-history-shared/match-history-meta';
import {
  matchHistoryFriendPredicate,
  matchHistoryOutcomeSql,
  matchHistoryWinnersSql,
} from '@product/match-history-shared/match-history-sql-exprs';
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
      ) || MATCH_HISTORY_META.hasErasedSeat(row['meta']),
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

function friendSessionsPageSql(
  person: string,
  gameId: string,
  cursor: FinishedSessionsCursor
): Sql<unknown> {
  const code = META_CODES.gameKind(gameId);
  return sql`WITH played AS (
        SELECT id, space_id, game_id, white_id, black_id, red_id, blue_id, outcome, winners, started_at, ended_at, record, created_at, updated_at, deleted_at
        FROM game_finished_sessions WHERE white_id = ${person} AND game_id = ${gameId} AND ended_at <= ${cursor.beforeAt} AND (ended_at < ${cursor.beforeAt} OR (ended_at = ${cursor.beforeAt} AND id < ${cursor.beforeId}))
        UNION ALL
        SELECT id, space_id, game_id, white_id, black_id, red_id, blue_id, outcome, winners, started_at, ended_at, record, created_at, updated_at, deleted_at
        FROM game_finished_sessions WHERE black_id = ${person} AND game_id = ${gameId} AND ended_at <= ${cursor.beforeAt} AND (ended_at < ${cursor.beforeAt} OR (ended_at = ${cursor.beforeAt} AND id < ${cursor.beforeId}))
        UNION ALL
        SELECT id, space_id, game_id, white_id, black_id, red_id, blue_id, outcome, winners, started_at, ended_at, record, created_at, updated_at, deleted_at
        FROM game_finished_sessions WHERE red_id = ${person} AND game_id = ${gameId} AND ended_at <= ${cursor.beforeAt} AND (ended_at < ${cursor.beforeAt} OR (ended_at = ${cursor.beforeAt} AND id < ${cursor.beforeId}))
        UNION ALL
        SELECT id, space_id, game_id, white_id, black_id, red_id, blue_id, outcome, winners, started_at, ended_at, record, created_at, updated_at, deleted_at
        FROM game_finished_sessions WHERE blue_id = ${person} AND game_id = ${gameId} AND ended_at <= ${cursor.beforeAt} AND (ended_at < ${cursor.beforeAt} OR (ended_at = ${cursor.beforeAt} AND id < ${cursor.beforeId}))
        UNION ALL
        SELECT mh.id, sp.space_id, CAST(${gameId} AS TEXT) AS game_id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id, ${matchHistoryOutcomeSql()} AS outcome, ${matchHistoryWinnersSql()} AS winners, mh.created_at AS started_at, mh.created_at AS ended_at, mh.payload AS record, mh.created_at, mh.updated_at, mh.deleted_at
        FROM match_history AS mh INNER JOIN match_history_spaces AS sp ON sp.match_id = mh.id LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3
        WHERE mh.white_id = ${person} AND ${matchHistoryFriendPredicate()} AND ((mh.meta / 16) % 32) = ${code} AND mh.created_at <= ${cursor.beforeAt} AND (mh.created_at < ${cursor.beforeAt} OR (mh.created_at = ${cursor.beforeAt} AND mh.id < ${cursor.beforeId}))
        UNION ALL
        SELECT mh.id, sp.space_id, CAST(${gameId} AS TEXT) AS game_id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id, ${matchHistoryOutcomeSql()} AS outcome, ${matchHistoryWinnersSql()} AS winners, mh.created_at AS started_at, mh.created_at AS ended_at, mh.payload AS record, mh.created_at, mh.updated_at, mh.deleted_at
        FROM match_history AS mh INNER JOIN match_history_spaces AS sp ON sp.match_id = mh.id LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3
        WHERE mh.black_id = ${person} AND ${matchHistoryFriendPredicate()} AND ((mh.meta / 16) % 32) = ${code} AND mh.created_at <= ${cursor.beforeAt} AND (mh.created_at < ${cursor.beforeAt} OR (mh.created_at = ${cursor.beforeAt} AND mh.id < ${cursor.beforeId}))
        UNION ALL
        SELECT mh.id, sp.space_id, CAST(${gameId} AS TEXT) AS game_id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id, ${matchHistoryOutcomeSql()} AS outcome, ${matchHistoryWinnersSql()} AS winners, mh.created_at AS started_at, mh.created_at AS ended_at, mh.payload AS record, mh.created_at, mh.updated_at, mh.deleted_at
        FROM match_history_extra_seats AS es INNER JOIN match_history AS mh ON mh.id = es.match_id INNER JOIN match_history_spaces AS sp ON sp.match_id = mh.id LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3
        WHERE es.owner_id = ${person} AND ${matchHistoryFriendPredicate()} AND ((mh.meta / 16) % 32) = ${code} AND es.ended_at <= ${cursor.beforeAt} AND mh.created_at <= ${cursor.beforeAt} AND (mh.created_at < ${cursor.beforeAt} OR (mh.created_at = ${cursor.beforeAt} AND mh.id < ${cursor.beforeId}))
      )
      SELECT id, space_id, game_id, white_id, black_id, red_id, blue_id, outcome, winners, started_at, ended_at, record, created_at, updated_at, deleted_at
      FROM played ORDER BY ended_at DESC, id DESC`;
}

export const finishedSessionsQuery = defineQuery({
  hydrates: ['game_finished_sessions'],
  name: 'finishedGameSessions',
  changesWith: 'owner',
  params: finishedSessionsParams,
  sampleParams: { gameId: 'game-sample', ...FINISHED_SESSIONS_START },
  limit: FINISHED_SESSIONS_PAGE,
  async run({ db, env }, { gameId, beforeAt, beforeId }) {
    const rows = await db.query(
      friendSessionsPageSql(env.actorId, gameId, { beforeAt, beforeId })
    );
    return { game_finished_sessions: rows.slice(0, FINISHED_SESSIONS_PAGE) };
  },
});
