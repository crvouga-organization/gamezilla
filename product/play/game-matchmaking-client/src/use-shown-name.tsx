import { t } from '@lingui/core/macro';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameText } from '@product/moderation-shared/display';
import type { UserWritten } from '@product/moderation-shared/user-written';
import { isErasedAccount } from '@product/profile-shared/deleted-account';

export function useShownName(profileId: () => string): () => string {
  const moderation = useModeration();
  const { rows, isLoading } = createQuery(
    () => sql<{
      username: UserWritten<'username'> | null;
      deleted_at: string | null;
    }>`
      SELECT CASE WHEN deleted_at IS NULL THEN username END AS username, deleted_at
      FROM profile WHERE id = ${profileId()}`
  );
  return () => {
    if (isErasedAccount(profileId())) return t`Deleted account`;
    if (isLoading()) return '';
    const profile = rows()[0];
    if (profile?.deleted_at) return t`Deleted account`;
    return (
      usernameText(moderation(), profile?.username, profileId()) || t`Player`
    );
  };
}
