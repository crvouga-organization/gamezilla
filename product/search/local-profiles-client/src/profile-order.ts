import { displayUsername } from '@product/moderation-shared/display';
import type { AppModeration } from '@product/moderation-shared/policy';
import {
  storedText,
  type UserWritten,
} from '@product/moderation-shared/user-written';
import { prepareUserSearch } from '@product/user-search-shared/user-search-match';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
export type SearchHitRow = {
  readonly id: string;
  readonly username: UserWritten<'username'>;
  readonly avatar_config: string | null;
};

function toResult(row: SearchHitRow): UserSearchResult {
  return {
    userId: row.id,
    username: row.username,
    avatarConfig: row.avatar_config,
  };
}

type Profile = Pick<SearchHitRow, 'id' | 'username'>;

function* orderedCandidates(
  rows: readonly Profile[],
  query: string,
  limited: boolean
) {
  const scoreMatch = prepareUserSearch(query);
  const scored: { score: number; name: string; id: string; index: number }[] =
    [];
  for (const [index, row] of rows.entries()) {
    if (index && index % 32 === 0) yield;
    const name = storedText(row.username);
    if (limited && (!row.id || !name)) continue;
    const score = scoreMatch({ userId: row.id, username: name });
    if (score !== null)
      scored.push({ score, name: name.toLowerCase(), id: row.id, index });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.name.localeCompare(b.name, 'en') ||
      a.id.localeCompare(b.id, 'en')
  );
  return scored;
}

export function* profileOrder(
  rows: readonly Profile[],
  query: string,
  policy: AppModeration,
  limit?: number
) {
  const order = query
    ? yield* orderedCandidates(rows, query, limit !== undefined)
    : undefined;
  const hits: number[] = [];
  const count = order?.length ?? rows.length;
  for (let i = 0; i < count; i++) {
    if (i % 16 === 15) yield;
    const index = order?.[i]?.index ?? i;
    const row = rows[index];
    if (!row || displayUsername(policy, row.username, row.id).masked) continue;
    hits.push(index);
    if (query && hits.length === limit) break;
  }
  return Uint32Array.from(hits);
}

export function completeOrder(...args: Parameters<typeof profileOrder>) {
  const work = profileOrder(...args);
  for (let i = 0; i <= args[0].length; i++) {
    const step = work.next();
    if (step.done) return step.value;
  }
  throw new Error('Profile ranking exceeded its work bound');
}

export function profilesAt(rows: readonly SearchHitRow[], order: Uint32Array) {
  return Array.from(order, (index) => {
    const row = rows[index];
    if (!row) throw new Error('Search result outside the current profile list');
    return toResult(row);
  });
}

export function rankProfiles(
  rows: readonly SearchHitRow[],
  query: string,
  policy: AppModeration,
  limit?: number
): readonly UserSearchResult[] {
  return profilesAt(rows, completeOrder(rows, query, policy, limit));
}
