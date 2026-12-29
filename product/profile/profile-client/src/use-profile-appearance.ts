import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useMyId } from '@product/auth-client/use-current-user';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  DEFAULT_PROFILE_APPEARANCE,
  type ProfileAppearance,
  savedProfileAppearance,
} from '@product/profile-shared/profile-appearance';
import { profileDetailsByOwnerSql } from '@product/profile-shared/social-row-sql';
import {
  type UpdateProfileAppearanceInput,
  updateProfileAppearanceMutation,
} from '@product/profile-shared/update-profile-appearance-mutation';
import { createMemo } from 'solid-js';

export function useOwnProfileAppearance() {
  const myId = useMyId();
  const details = createQuery(() => profileDetailsByOwnerSql(myId()));
  const canShowBadge = useCan(PERMISSION.profileShowMembershipBadge);
  const canApplyTheme = useCan(PERMISSION.profileApplyTheme);
  const saved = createMemo(() => {
    const row = details.rows()[0];
    return row?.['owner_id'] === myId()
      ? savedProfileAppearance(row)
      : DEFAULT_PROFILE_APPEARANCE;
  });
  const visible = createMemo(
    (): ProfileAppearance => ({
      showMembershipBadge: saved().showMembershipBadge && canShowBadge(),
      profileTheme: canApplyTheme() ? saved().profileTheme : 'default',
    })
  );
  return {
    saved,
    visible,
    canShowBadge,
    canApplyTheme,
    isLoading: details.isLoading,
  };
}

export function useSaveProfileAppearance() {
  const mutations = useMutationClient();
  return async (change: UpdateProfileAppearanceInput) => {
    const result = await mutations.mutate(
      updateProfileAppearanceMutation,
      change
    );
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
}
