import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMyId } from '@product/auth-client/use-current-user';
import { knownProfilesSql } from '@product/local-profiles-client/local-profiles';
import type { SearchHitRow } from '@product/local-profiles-client/profile-order';
import { useModeration } from '@product/moderation-client/moderation-context';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import { type Accessor, createMemo } from 'solid-js';
import { useRankedProfiles } from './use-ranked-profiles';

export function useKnownUserProfiles(query: Accessor<string>) {
  const myId = useMyId();
  const moderation = useModeration();
  const trimmed = createMemo(() => query().trim());
  const known = createQuery(() => knownProfilesSql(myId(), trimmed()));
  const ranked = useRankedProfiles(() => known.rows(), trimmed, moderation);
  return {
    matches: ranked.matches,
    profiles: ranked.profiles,
    isLoading: () => known.isLoading() || ranked.isLoading(),
  };
}

export function createProfileChoices(
  matches: ReturnType<typeof useRankedProfiles>['matches'],
  listedIds: Accessor<ReadonlySet<string>>,
  remote: Accessor<readonly UserSearchResult[]>
) {
  const local = createMemo(() => {
    const listed = listedIds();
    const ranked = matches();
    const ids = new Set<string>();
    const rows: SearchHitRow[] = [];
    if (ranked) {
      for (let index = 0; index < ranked.length; index++) {
        const row = ranked.at(index);
        if (!row || listed.has(row.id) || ids.has(row.id)) continue;
        ids.add(row.id);
        rows.push(row);
      }
    }
    return { ids, rows };
  });
  return createMemo(() => {
    const { ids, rows } = local();
    const listed = listedIds();
    const updates = new Map<string, UserSearchResult>();
    const extra: string[] = [];
    for (const person of remote()) {
      const id = person.userId;
      if (listed.has(id)) continue;
      if (!ids.has(id) && !updates.has(id)) extra.push(id);
      updates.set(id, person);
    }
    return profileChoices(rows, updates, extra);
  });
}

function profileChoices(
  rows: readonly SearchHitRow[],
  updates: ReadonlyMap<string, UserSearchResult>,
  extra: readonly string[]
) {
  return {
    length: rows.length + extra.length,
    at(index: number): UserSearchResult | undefined {
      const row = rows[index];
      if (row)
        return (
          updates.get(row.id) ?? {
            userId: row.id,
            username: row.username,
            avatarConfig: row.avatar_config,
          }
        );
      const id = extra[index - rows.length];
      return id === undefined ? undefined : updates.get(id);
    },
  };
}
