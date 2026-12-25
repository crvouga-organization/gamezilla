import { createQuery } from '@platform/sync-engine-client/create-query';
import type { ProfileRow } from '@product/profile-shared/profile-row-sql';
import { profileRowByIdSql } from '@product/profile-shared/profile-row-sql';
import { type Accessor, createMemo } from 'solid-js';

export type ProfileRowState = {
  row: Accessor<ProfileRow | null>;
  isLoading: Accessor<boolean>;
};

export function useProfileRow(
  profileId: Accessor<string | null>
): ProfileRowState {
  const enabled = createMemo(() => {
    const id = profileId();
    return id !== null && id.length > 0;
  });
  const { rows, isLoading } = createQuery(() => {
    const id = profileId();
    return profileRowByIdSql(id !== null && id.length > 0 ? id : '');
  });
  const row = createMemo(() => {
    if (!enabled()) return null;
    return rows()[0] ?? null;
  });
  const loading = createMemo(() => enabled() && isLoading());
  return {
    row,
    isLoading: loading,
  };
}
