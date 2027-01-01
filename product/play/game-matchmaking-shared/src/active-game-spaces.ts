import sql from '@platform/sql-shared/sql';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';

type Space = { readonly id: string };

function queryActiveSpaces(tx: Pick<MutationDb, 'query'>, person: string) {
  return tx.query(sql<Space>`
    WITH active_spaces AS (
      SELECT s.id
      FROM spaces s
      WHERE s.host_member_id = ${person}
        AND s.deleted_at IS NULL
        AND s.stopped_at IS NULL
        AND s.ended_at IS NULL
      UNION
      SELECT s.id
      FROM spaces_users u
      INNER JOIN spaces s ON s.id = u.space_id
      WHERE u.user_id = ${person}
        AND u.deleted_at IS NULL
        AND s.deleted_at IS NULL
        AND s.stopped_at IS NULL
        AND s.ended_at IS NULL
    )
    SELECT active_spaces.id
    FROM active_spaces
    ORDER BY active_spaces.id
  `);
}

/** Share the membership read during one save. Always check the live rooms anew. */
export function readActiveGameSpaces(
  tx: Pick<MutationDb, 'query'>,
  person: string
): Promise<readonly Space[]> {
  return rememberRead<readonly Space[]>(
    tx,
    `game-session-spaces:${person}`,
    () => queryActiveSpaces(tx, person),
    (rows): rows is readonly Space[] =>
      Array.isArray(rows) &&
      rows.every(
        (row: unknown) =>
          typeof row === 'object' &&
          row !== null &&
          'id' in row &&
          typeof row.id === 'string'
      )
  );
}
