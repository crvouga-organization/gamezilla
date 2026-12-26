import sql, { join, type Sql } from '@platform/sql-shared/sql';
import {
  createIdPages,
  createQuery,
  type QueryResult,
} from '@platform/sync-engine-client/create-query';
import { type Accessor, createMemo, mapArray } from 'solid-js';

export type PrivateMatch = {
  readonly game_id: string;
  readonly setup: string | null;
  readonly hand: string | null;
};

type Read = (query: Accessor<Sql<PrivateMatch>>) => QueryResult<PrivateMatch>;

function secrets(owner: string, ids: readonly string[]) {
  const games = join(ids);
  return sql<PrivateMatch>`
    SELECT game_id, setup, NULL AS hand FROM chess_multiplayer_setups
    WHERE owner_id = ${owner} AND deleted_at IS NULL AND game_id IN (${games})
    UNION ALL
    SELECT game_id, NULL AS setup, hand FROM chess_multiplayer_hands
    WHERE owner_id = ${owner} AND deleted_at IS NULL AND game_id IN (${games})`;
}

export function usePrivateMatchData(
  owner: Accessor<string>,
  matches: Accessor<readonly { readonly id: string }[]>,
  read: Read = createQuery
) {
  const pages = createIdPages(
    () => (owner() ? matches().map((game) => game.id) : []),
    100
  );
  const queries = mapArray(pages, (ids) => read(() => secrets(owner(), ids)));
  const byGame = createMemo(() => {
    const index = new Map<string, PrivateMatch>();
    for (const query of queries()) {
      if (query.isLoading()) continue;
      for (const row of query.rows()) {
        const known = index.get(row.game_id);
        index.set(
          row.game_id,
          known
            ? {
                game_id: row.game_id,
                hand: known.hand ?? row.hand,
                setup: known.setup ?? row.setup,
              }
            : row
        );
      }
    }
    return index;
  });
  return {
    byGame,
    loading: () => queries().some((query) => query.isLoading()),
  };
}
