import sql, { type Sql } from '@platform/sql-shared/sql';
import { MATCH_HISTORY_META_VERSION } from './match-history-meta';

export function matchHistoryOutcomeSql(): Sql<unknown> {
  return sql`CASE mh.meta / 524288 % 8
    WHEN 1 THEN 'white'
    WHEN 2 THEN 'black'
    WHEN 3 THEN 'red'
    WHEN 4 THEN 'blue'
    WHEN 5 THEN 'draw'
    WHEN 6 THEN 'unscored'
    ELSE 'aborted'
  END`;
}

export function matchHistoryWinnersSql(): Sql<unknown> {
  return sql`(
    CASE WHEN ((mh.meta / 274877906944) % 2) <> 0 THEN 'white,' ELSE '' END ||
    CASE WHEN ((mh.meta / 549755813888) % 2) <> 0 THEN 'black,' ELSE '' END ||
    CASE WHEN ((mh.meta / 1099511627776) % 2) <> 0 THEN 'red,' ELSE '' END ||
    CASE WHEN ((mh.meta / 2199023255552) % 2) <> 0 THEN 'blue,' ELSE '' END
  )`;
}

export function matchHistoryStandInsSql(): Sql<unknown> {
  return sql`(
    CASE WHEN ((mh.meta / 4398046511104) % 2) <> 0 THEN 'white,' ELSE '' END ||
    CASE WHEN ((mh.meta / 8796093022208) % 2) <> 0 THEN 'black,' ELSE '' END ||
    CASE WHEN ((mh.meta / 17592186044416) % 2) <> 0 THEN 'red,' ELSE '' END ||
    CASE WHEN ((mh.meta / 35184372088832) % 2) <> 0 THEN 'blue,' ELSE '' END
  )`;
}

export function matchHistoryGameKindSql(): Sql<unknown> {
  return sql`CASE mh.meta / 16 % 32
    WHEN 1 THEN 'chess'
    WHEN 2 THEN 'chess960'
    WHEN 3 THEN 'king-of-the-hill'
    WHEN 4 THEN 'three-check'
    WHEN 5 THEN 'quoridor'
    WHEN 6 THEN 'quoridor-four'
    WHEN 7 THEN 'hearts'
    WHEN 8 THEN 'battleship'
    WHEN 9 THEN 'connect-four'
    WHEN 10 THEN 'word-tiles'
    WHEN 11 THEN 'pong'
    WHEN 12 THEN 'light-cycles'
    WHEN 13 THEN 'numberlink'
    WHEN 14 THEN 'sokoban'
    WHEN 15 THEN 'custom'
    WHEN 16 THEN 'quoridor-hill'
    WHEN 17 THEN 'light-cycles-3'
    WHEN 18 THEN 'light-cycles-4'
    WHEN 19 THEN 'word-tiles-3'
    WHEN 20 THEN 'word-tiles-4'
    ELSE ''
  END`;
}

export function matchHistoryTimeControlSql(): Sql<unknown> {
  return sql`CASE mh.meta / 512 % 1024
    WHEN 1 THEN '1+0'
    WHEN 2 THEN '2+1'
    WHEN 3 THEN '3+0'
    WHEN 4 THEN '3+2'
    WHEN 5 THEN '5+0'
    WHEN 6 THEN '5+3'
    WHEN 7 THEN '10+0'
    WHEN 8 THEN '10+5'
    WHEN 9 THEN '15+10'
    WHEN 10 THEN '30+0'
    WHEN 11 THEN '30+20'
    WHEN 12 THEN '1d'
    WHEN 13 THEN '3d'
    WHEN 14 THEN '7d'
    ELSE NULL
  END`;
}

export function matchHistoryFinishedPredicate(): Sql<unknown> {
  return sql`((mh.meta / 524288) % 8) IN (1, 2, 3, 4, 5) AND mh.deleted_at IS NULL`;
}

export function matchHistoryOnlinePredicate(): Sql<unknown> {
  return sql`((mh.meta / 268435456) % 2) = 0`;
}

function matchHistoryRatedPredicate(): Sql<unknown> {
  const version = sql`(mh.meta % 16)`;
  const ratedAndFriendFlags = sql`((mh.meta / 134217728) % 4)`;
  return sql`${version} = ${MATCH_HISTORY_META_VERSION} AND ${ratedAndFriendFlags} = 1`;
}

export function matchHistoryFriendPredicate(): Sql<unknown> {
  return sql`((mh.meta / 268435456) % 2) <> 0`;
}

export const MATCH_HISTORY_SQL_EXPRS = {
  matchHistoryOutcomeSql,
  matchHistoryWinnersSql,
  matchHistoryStandInsSql,
  matchHistoryGameKindSql,
  matchHistoryTimeControlSql,
  matchHistoryFinishedPredicate,
  matchHistoryOnlinePredicate,
  matchHistoryRatedPredicate,
  matchHistoryFriendPredicate,
} as const;
