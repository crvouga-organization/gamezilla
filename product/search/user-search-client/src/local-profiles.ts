import sql, {
  join,
  type Sql,
  type SqlFragment,
} from '@platform/sql-shared/sql';
import { displayUsername } from '@product/moderation-shared/display';
import type { AppModeration } from '@product/moderation-shared/policy';
import {
  storedText,
  type UserWritten,
} from '@product/moderation-shared/user-written';
import {
  canCollapseQuery,
  collapseSearchSeparators,
  maxEditDistanceForLength,
  normalizeSearchQuery,
  prepareUserSearch,
  tokenizeSearchQuery,
} from '@product/user-search-shared/user-search-match';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';

function candidateToken(token: string): SqlFragment {
  const id = sql`instr(lower(p.id), ${token}) = 1`;
  if (!canCollapseQuery(token))
    return sql`(instr(p.username_norm, ${token}) > 0 OR ${id})`;
  const clean = collapseSearchSeparators(token);
  const edits = maxEditDistanceForLength(clean.length);
  const width = Math.floor((clean.length - edits) / (edits + 1));
  const separatedChunks = new Set<string>();
  for (let i = 0; i <= edits; i++) {
    const start = i * (width + 1);
    separatedChunks.add(clean.slice(start, start + width));
  }
  const matches = [...separatedChunks].map(
    (chunk) =>
      sql`instr(replace(replace(p.username_norm, '_', ''), '-', ''), ${chunk}) > 0`
  );
  return sql`(${join(matches, ' OR ')} OR ${id})`;
}

function candidates(query: string): SqlFragment {
  if (query.length === 0) return sql`true`;
  const normalized = normalizeSearchQuery(query);
  if (!normalized) return sql`false`;
  const whole = candidateToken(normalized);
  const tokens = tokenizeSearchQuery(query);
  const first = tokens[0];
  return tokens.length > 1 && first !== undefined
    ? sql`(${whole} OR ${candidateToken(first)})`
    : whole;
}

type SearchHitRow = {
  readonly id: string;
  readonly username: UserWritten<'username'>;
  readonly avatar_config: string | null;
};

type HiderRow = {
  readonly id: string;
};

function emptySearchSql(): Sql<SearchHitRow> {
  return sql<SearchHitRow>`
    SELECT
      CAST(NULL AS TEXT) AS id,
      CAST(NULL AS TEXT) AS username,
      CAST(NULL AS TEXT) AS avatar_config
    WHERE false
  `;
}

export function localHidersSql(myId: string): Sql<HiderRow> {
  if (myId.length === 0) {
    return sql<HiderRow>`SELECT CAST(NULL AS TEXT) AS id WHERE false`;
  }
  return sql<HiderRow>`
    SELECT their_block.blocker_id AS id
    FROM friends_blocks AS their_block
    LEFT JOIN friends_blocks AS my_block
      ON my_block.blocker_id = ${myId}
        AND my_block.blocked_id = their_block.blocker_id
        AND my_block.deleted_at IS NULL
    WHERE their_block.deleted_at IS NULL
      AND their_block.blocked_id = ${myId}
      AND my_block.blocker_id IS NULL
  `;
}

export function localProfilesSql(
  myId: string,
  query: string
): Sql<SearchHitRow> {
  if (myId.length === 0 || query.length === 0) {
    return emptySearchSql();
  }
  return sql<SearchHitRow>`
    SELECT
      p.id,
      p.username,
      p.avatar_config
    FROM profile AS p
    WHERE p.id <> ${myId}
      AND p.deleted_at IS NULL
      AND p.username_norm <> '' AND ${candidates(query)}
      AND NOT EXISTS (
        SELECT 1
        FROM (${localHidersSql(myId)}) AS hider
        WHERE hider.id = p.id
      )
    ORDER BY p.username_norm ASC
  `;
}

export function knownProfilesSql(myId: string, query: string) {
  return sql<SearchHitRow>`
    SELECT p.id, p.username, p.avatar_config FROM profile AS p
    WHERE p.id <> ${myId} AND p.deleted_at IS NULL
      AND p.username_norm <> '' AND ${candidates(query)}
      AND NOT EXISTS (
        SELECT 1 FROM friends_blocks AS b
        WHERE b.deleted_at IS NULL AND b.blocker_id = p.id AND b.blocked_id = ${myId}
      )
    ORDER BY p.username_norm ASC
  `;
}

function toResult(row: SearchHitRow): UserSearchResult {
  return {
    userId: row.id,
    username: row.username,
    avatarConfig: row.avatar_config,
  };
}

export function rankProfiles(
  rows: readonly SearchHitRow[],
  query: string,
  policy: AppModeration,
  limit?: number
): readonly UserSearchResult[] {
  const visible = (row: SearchHitRow) =>
    !displayUsername(policy, row.username, row.id).masked;
  if (!query) return rows.filter(visible).map(toResult);
  const scoreMatch = prepareUserSearch(query);
  const scored: { score: number; name: string; row: SearchHitRow }[] = [];
  for (const row of rows) {
    const name = storedText(row.username);
    if (limit !== undefined && (!row.id || !name)) continue;
    const score = scoreMatch({ userId: row.id, username: name });
    if (score !== null) scored.push({ score, name: name.toLowerCase(), row });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.name.localeCompare(b.name, 'en') ||
      a.row.id.localeCompare(b.row.id, 'en')
  );
  const hits: UserSearchResult[] = [];
  for (const { row } of scored) {
    if (!visible(row)) continue;
    hits.push(toResult(row));
    if (hits.length === limit) break;
  }
  return hits;
}
