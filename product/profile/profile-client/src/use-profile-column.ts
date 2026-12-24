import {
  type UserWritten,
  writtenText,
} from '@product/moderation-shared/stored-text';
import { profileRowByIdSql } from '@product/profile-shared/profile-row-sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { type Accessor, createMemo } from 'solid-js';

const ProfileField = {
  avatarConfig: 'avatar_config',
  createdAt: 'created_at',
  accountKind: 'account_kind',
} as const satisfies Record<string, string>;

export type ProfileFieldKey = keyof typeof ProfileField;

export type ProfileColumn = {
  readonly value: Accessor<string | null>;
  readonly isLoading: Accessor<boolean>;
};

export function useProfileFields(profileId: Accessor<string>) {
  const { rows, isLoading } = createQuery(() => profileRowByIdSql(profileId()));
  const column = (field: ProfileFieldKey) => {
    const cell = rows()[0]?.[ProfileField[field]];
    return typeof cell === 'string' ? cell : null;
  };
  const username = () => writtenText('username', rows()[0]?.username);
  const missing = () => !isLoading() && rows().length === 0;
  return { column, username, isLoading, missing };
}

export function useProfileColumn(
  profileId: Accessor<string>,
  field: ProfileFieldKey
): ProfileColumn {
  const { column, isLoading } = useProfileFields(profileId);
  const value = createMemo(() => column(field));
  return { value, isLoading };
}

export type ProfileUsername = {
  readonly value: Accessor<UserWritten<'username'> | null>;
  readonly isLoading: Accessor<boolean>;
};

export function useProfileUsername(
  profileId: Accessor<string>
): ProfileUsername {
  const { username, isLoading } = useProfileFields(profileId);
  const value = createMemo(username);
  return { value, isLoading };
}
