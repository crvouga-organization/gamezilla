import type { SqlClient } from '@platform/sql-client-shared/interface';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';
import type { Sql } from '@platform/sql-shared/sql';

export function countingMatchQueries(db: SqlClient) {
  let bytes = 0;
  let matchReads = 0;
  let scans = 0;
  let friendReads = 0;
  const counting: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    run: (statement) => db.run(statement),
    prepare: (statement) => db.prepare(statement),
    transaction: (fn, mode) => db.transaction(fn, mode),
    query: async <T extends Record<string, unknown>>(statement: Sql<T>) => {
      if (statement.sql.includes('chess_multiplayer_games')) {
        matchReads += 1;
        if (
          !statement.sql.includes('FROM profile AS p') &&
          !statement.sql.includes('chess_multiplayer_setups')
        )
          scans += 1;
      }
      if (statement.sql.includes('game_finished_sessions')) friendReads += 1;
      const rows = await db.query(statement);
      bytes += JSON.stringify(rows).length;
      return rows;
    },
  };
  return {
    db: withScopedRequestCache(counting),
    bytes: () => bytes,
    matchReads: () => matchReads,
    scans: () => scans,
    friendReads: () => friendReads,
  };
}
