import {
  deletedAccountSql,
  isErasedAccount,
} from '@libs/profile-shared-ts/deleted-account';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import type { Accessor } from 'solid-js';

export function useDeletedAccount(
  profileId: Accessor<string>
): Accessor<boolean> {
  const { rows, isLoading } = createQuery(() => deletedAccountSql(profileId()));
  return () =>
    isErasedAccount(profileId()) || (!isLoading() && rows().length > 0);
}
