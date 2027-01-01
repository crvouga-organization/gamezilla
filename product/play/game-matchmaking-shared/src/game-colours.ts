import sql, { join } from '@platform/sql-shared/sql';

const COLOUR_BALANCE_WINDOW = 20;

function recent(owner: string) {
  return sql`SELECT white_id AS owner_id, 1 AS step FROM (
    SELECT white_id FROM chess_multiplayer_games
    WHERE white_id = ${owner} AND outcome NOT IN ('ongoing', 'aborted') AND deleted_at IS NULL
    ORDER BY created_at DESC LIMIT ${COLOUR_BALANCE_WINDOW}
  ) AS recent_white
  UNION ALL SELECT black_id AS owner_id, -1 AS step FROM (
    SELECT black_id FROM chess_multiplayer_games
    WHERE black_id = ${owner} AND outcome NOT IN ('ongoing', 'aborted') AND deleted_at IS NULL
    ORDER BY created_at DESC LIMIT ${COLOUR_BALANCE_WINDOW}
  ) AS recent_black`;
}

export function coloursQuery(owners: readonly string[]) {
  const [a, b, c, d] = owners;
  if (a !== undefined && b !== undefined && owners.length <= 4) {
    return sql<{ readonly owner_id: string; readonly balance: unknown }>`
      WITH played AS (
        ${recent(a)} UNION ALL ${recent(b)}
        ${c === undefined ? sql`` : sql` UNION ALL ${recent(c)}`}
        ${d === undefined ? sql`` : sql` UNION ALL ${recent(d)}`}
      ) SELECT played.owner_id, SUM(played.step) AS balance FROM played GROUP BY played.owner_id`;
  }
  return sql<{
    readonly owner_id: string;
    readonly balance: unknown;
  }>`WITH white_recent AS (
    SELECT white_id AS owner_id, 1 AS step, ROW_NUMBER() OVER (PARTITION BY white_id ORDER BY created_at DESC) AS rn
    FROM chess_multiplayer_games
    WHERE white_id IN (${join(owners)}) AND outcome NOT IN ('ongoing', 'aborted') AND deleted_at IS NULL
  ),
  black_recent AS (
    SELECT black_id AS owner_id, -1 AS step, ROW_NUMBER() OVER (PARTITION BY black_id ORDER BY created_at DESC) AS rn
    FROM chess_multiplayer_games
    WHERE black_id IN (${join(owners)}) AND outcome NOT IN ('ongoing', 'aborted') AND deleted_at IS NULL
  ),
  played AS (
    SELECT owner_id, step FROM white_recent WHERE rn <= ${COLOUR_BALANCE_WINDOW}
    UNION ALL
    SELECT owner_id, step FROM black_recent WHERE rn <= ${COLOUR_BALANCE_WINDOW}
  )
  SELECT played.owner_id, SUM(played.step) AS balance FROM played GROUP BY played.owner_id`;
}
