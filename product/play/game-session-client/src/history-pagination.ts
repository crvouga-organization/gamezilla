import sql, { type Sql } from '@platform/sql-shared/sql';
import type { QueryResult } from '@platform/sync-engine-client/create-query';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { type Accessor, createMemo, createSignal, mapArray } from 'solid-js';
import { sameItems } from './history-identity';

export type FinishedMatch = MultiplayerGame & {
  readonly created_at?: string | null;
  readonly updated_at?: string | null;
};
const MATCH_PAGE_SIZE = 100;

function matchPool(namespace: string | undefined) {
  if (namespace === undefined) return sql``;
  return namespace === ''
    ? sql`AND (time_control IS NULL OR time_control NOT LIKE ${'%/%'})`
    : sql`AND (time_control IS NULL OR time_control LIKE ${namespace + '%'})`;
}

function savedFilter(ids: readonly string[] | null) {
  if (ids === null) return sql``;
  return sql`AND id IN (SELECT saved.atom FROM json_each(${JSON.stringify(ids)}) AS saved)`;
}

type Read = (query: Accessor<Sql<FinishedMatch>>) => QueryResult<FinishedMatch>;
type Page = Accessor<QueryResult<FinishedMatch> | undefined>;
type Cursor = Pick<FinishedMatch, 'id' | 'updated_at'>;

function after(cursor?: Cursor) {
  if (!cursor) return sql``;
  const at = cursor.updated_at;
  if (at === null || at === undefined)
    return sql`AND updated_at IS NULL AND id > ${cursor.id}`;
  return sql`AND (updated_at < ${at} OR (updated_at = ${at} AND id > ${cursor.id}) OR updated_at IS NULL)`;
}

function select(base: Sql<unknown>, cursor?: Cursor) {
  return sql<FinishedMatch>`${base} ${after(cursor)}
    ORDER BY updated_at DESC, id ASC LIMIT ${MATCH_PAGE_SIZE + 1}`;
}

export function retain<T>(query: QueryResult<T>, base: Accessor<unknown>) {
  const latest = createMemo<{
    scope: unknown;
    rows: readonly T[];
  }>((previous) => {
    const scope = base();
    if (!query.isLoading()) return { scope, rows: query.rows() };
    return previous !== undefined && previous.scope === scope
      ? previous
      : { scope, rows: [] };
  });
  return { isLoading: query.isLoading, rows: () => latest().rows };
}

function following(previous: Page, base: Accessor<Sql<unknown>>, read: Read) {
  const cursor = createMemo(
    () => {
      const page = previous();
      if (!page) return;
      const rows = page.rows();
      return rows.length > MATCH_PAGE_SIZE
        ? rows[MATCH_PAGE_SIZE - 1]
        : undefined;
    },
    { equals: (a, b) => a?.id === b?.id && a?.updated_at === b?.updated_at }
  );
  return createMemo(() => {
    const edge = cursor();
    if (edge)
      return retain(
        read(() => select(base(), edge)),
        base
      );
    return undefined;
  });
}

function combine(pages: readonly Page[]) {
  const rows: FinishedMatch[] = [];
  const seen = new Set<string>();
  let loading = false;
  for (const page of pages) {
    const result = page();
    if (!result) return { rows, loading: true, next: undefined };
    loading ||= result.isLoading();
    const current = result.rows();
    for (const row of current.slice(0, MATCH_PAGE_SIZE)) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      rows.push(row);
    }
    if (current.length <= MATCH_PAGE_SIZE)
      return { rows, loading, next: undefined };
  }
  return { rows, loading, next: pages.at(-1) };
}

export function createFinishedMatches(
  owner: Accessor<string>,
  gameId: Accessor<string>,
  filters: {
    namespace: Accessor<string | undefined>;
    saved: Accessor<readonly string[] | null>;
  },
  read: Read
) {
  const base = createMemo(() => {
    gameId();
    const id = owner();
    return sql`SELECT * FROM chess_multiplayer_games
      WHERE (white_id = ${id} OR black_id = ${id} OR red_id = ${id} OR blue_id = ${id})
        AND deleted_at IS NULL AND outcome <> 'ongoing'
        ${matchPool(filters.namespace())} ${savedFilter(filters.saved())}`;
  });
  const first = retain(
    read(() => select(base())),
    base
  );
  const head = () => first;
  const chain = createMemo(() => {
    base();
    return createSignal<readonly Page[]>([]);
  });
  const tail = mapArray(
    () => chain()[0](),
    (previous) => following(previous, base, read)
  );
  const snapshot = createMemo<
    ReturnType<typeof combine> & { scope: Sql<unknown> }
  >((previous) => {
    const scope = base();
    const page = combine([head, ...tail()]);
    const rows =
      page.loading && previous?.scope === scope ? previous.rows : page.rows;
    return { ...page, scope, rows };
  });
  return {
    rows: createMemo(() => snapshot().rows, { equals: sameItems }),
    isLoading: () => snapshot().loading,
    hasMore: () => {
      const { rows, loading, next } = snapshot();
      return !!next || (loading && rows.length > 0);
    },
    loadMore() {
      const { next, loading } = snapshot();
      if (next && !loading)
        chain()[1]((pages) =>
          pages.at(-1) === next ? pages : [...pages, next]
        );
    },
  };
}
