import { present } from '@platform/assert-shared/present';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  BEHIND_BOOKMARKS,
  type Bookmark,
  bookmarkToken,
  type QueryBookmark,
  readBookmarkToken,
} from '@platform/sync-engine-shared/bookmark';
import {
  ownerChangeIds,
  ownerTopic,
} from '@platform/sync-engine-shared/owner-changes';
import type { QueryTables } from '@platform/sync-engine-shared/queries-types';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import { type ChangeNumbers, readChangeNumbers } from './topic-positions';

export type ChangesBehind = string | (() => Promise<string>);

type BookmarkedQuery = {
  readonly changesBehind: ChangesBehind;
  readonly bookmark: QueryBookmark;
  readonly limit: number;
  readonly held: string;
  readonly nowMs?: number | undefined;
  readonly answer: (bookmark: Bookmark | undefined) => Promise<QueryResponse>;
};

const COUNTED_FROM_THE_START = '0';

export function changesBehindId(actorId: string): string {
  const [id] = ownerChangeIds(ownerTopic(actorId), new Set([BEHIND_BOOKMARKS]));
  return present(id, 'the number of changes behind a bookmark');
}

export function changesBehindIn(
  numbers: ChangeNumbers,
  actorId: string
): string {
  return numbers.get(changesBehindId(actorId)) ?? COUNTED_FROM_THE_START;
}

export function changesBehindReader(
  db: Pick<SqlClient, 'query'>,
  actorId: string
): () => Promise<string> {
  let pending: Promise<string> | undefined;
  return () => {
    pending ??= readChangeNumbers(db, [changesBehindId(actorId)]).then(
      (numbers) => changesBehindIn(numbers, actorId)
    );
    return pending;
  };
}

function rowsIn(tables: QueryTables): number {
  return Object.values(tables).reduce((sum, rows) => sum + rows.length, 0);
}

function withNextBookmark(
  { bookmark, limit, nowMs }: BookmarkedQuery,
  response: QueryResponse,
  changesBehind: string
): QueryResponse {
  if (response.status !== 'ok' || !('tables' in response)) return response;
  const isWhole = rowsIn(response.tables) < limit;
  const mark = bookmark.next(response.tables, isWhole, nowMs);
  return mark === null
    ? response
    : { ...response, bookmark: bookmarkToken({ mark, changesBehind }) };
}

export async function answerWithBookmark(
  query: BookmarkedQuery
): Promise<QueryResponse> {
  const { answer, changesBehind } = query;
  const held = readBookmarkToken(query.held);
  if (held === null)
    return withNextBookmark(
      query,
      await answer(undefined),
      COUNTED_FROM_THE_START
    );
  const { mark, open } = held;
  const answerSince = (changedBehind: boolean) =>
    answer({ mark, open, changedBehind });
  if (typeof changesBehind === 'string')
    return withNextBookmark(
      query,
      await answerSince(changesBehind !== held.changesBehind),
      changesBehind
    );
  const [behind, response] = await Promise.all([
    changesBehind(),
    answerSince(false),
  ]);
  return withNextBookmark(
    query,
    behind === held.changesBehind ? response : await answerSince(true),
    behind
  );
}
