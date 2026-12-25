import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMyId } from '@product/auth-client/use-current-user';
import { useModeration } from '@product/moderation-client/moderation-context';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import { type Accessor, createMemo } from 'solid-js';
import { knownProfilesSql, rankProfiles } from './local-profiles';

export function useKnownUserProfiles(query: Accessor<string>): {
  readonly profiles: Accessor<readonly UserSearchResult[]>;
  readonly isLoading: Accessor<boolean>;
} {
  const myId = useMyId();
  const moderation = useModeration();
  const trimmed = createMemo(() => query().trim());
  const known = createQuery(() => knownProfilesSql(myId(), trimmed()));
  const profiles = createMemo(() =>
    rankProfiles(known.rows(), trimmed(), moderation())
  );
  return { profiles, isLoading: known.isLoading };
}
