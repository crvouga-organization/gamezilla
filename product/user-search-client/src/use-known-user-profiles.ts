import { useMyId } from '@product/auth-client/use-current-user';
import { useModeration } from '@product/moderation-client/moderation-context';
import { displayUsername } from '@product/moderation-shared/display';
import type { AppModeration } from '@product/moderation-shared/policy';
import {
  storedText,
  type UserWritten,
} from '@product/moderation-shared/user-written';
import { scoreUserSearchMatch } from '@product/user-search-shared/user-search-match';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { type Accessor, createMemo } from 'solid-js';

type KnownProfileRow = {
  readonly id: string;
  readonly username: UserWritten<'username'>;
  readonly avatar_config: string | null;
};

function toResult(row: KnownProfileRow): UserSearchResult {
  return {
    userId: row.id,
    username: row.username,
    avatarConfig: row.avatar_config,
  };
}

function rankKnownProfiles(
  rows: readonly KnownProfileRow[],
  rawQuery: string,
  policy: AppModeration
): readonly UserSearchResult[] {
  const visible = rows.filter(
    (row) => !displayUsername(policy, row.username, row.id).masked
  );
  if (rawQuery.length === 0) return visible.map(toResult);
  const scored: {
    readonly score: number;
    readonly name: string;
    readonly hit: UserSearchResult;
  }[] = [];
  for (const row of visible) {
    const name = storedText(row.username);
    const score = scoreUserSearchMatch(rawQuery, {
      userId: row.id,
      username: name,
    });
    if (score === null) continue;
    scored.push({ score, name: name.toLowerCase(), hit: toResult(row) });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.name.localeCompare(b.name, 'en') ||
      a.hit.userId.localeCompare(b.hit.userId, 'en')
  );
  return scored.map((entry) => entry.hit);
}

export function useKnownUserProfiles(query: Accessor<string>): {
  readonly profiles: Accessor<readonly UserSearchResult[]>;
  readonly isLoading: Accessor<boolean>;
} {
  const myId = useMyId();
  const moderation = useModeration();
  const known = createQuery(
    () => sql<KnownProfileRow>`
    SELECT p.id, p.username, p.avatar_config FROM profile AS p
    WHERE p.id <> ${myId()} AND p.deleted_at IS NULL
      AND p.username_norm <> ''
      AND NOT EXISTS (
        SELECT 1 FROM friends_blocks AS b
        WHERE b.deleted_at IS NULL AND b.blocker_id = p.id AND b.blocked_id = ${myId()}
      )
    ORDER BY p.username_norm ASC
  `
  );
  const profiles = createMemo(() =>
    rankKnownProfiles(known.rows(), query().trim(), moderation())
  );
  return { profiles, isLoading: known.isLoading };
}
