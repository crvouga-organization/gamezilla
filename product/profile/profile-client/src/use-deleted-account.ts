import { createQuery } from '@platform/sync-engine-client/create-query';
import {
  deletedAccountSql,
  isErasedAccount,
} from '@product/profile-shared/deleted-account';
import type { Accessor } from 'solid-js';

export function useDeletedAccount(
  profileId: Accessor<string>
): Accessor<boolean> {
  const { rows, isLoading } = createQuery(() => deletedAccountSql(profileId()));
  return () =>
    isErasedAccount(profileId()) || (!isLoading() && rows().length > 0);
}
