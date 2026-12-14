import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { usernameText } from '@libs/moderation-shared-ts/display';
import { writtenText } from '@libs/moderation-shared-ts/user-written';
import { useProfileRow } from '@libs/profile-client-ts/public-use-profile-row';
import { type Accessor, createMemo, mapArray } from 'solid-js';
import type { SpacePerson } from './space-person-view';

export function useSpacePerson(
  profileId: Accessor<string | null>
): Accessor<SpacePerson | null> {
  const profile = useProfileRow(profileId);
  const moderation = useModeration();
  return createMemo(() => {
    const current = profileId();
    if (current === null || current.length === 0) return null;
    if (profile.isLoading()) return null;
    const row = profile.row();
    const username = writtenText('username', row?.username);
    return {
      id: current,
      name: usernameText(moderation(), username, current),
      avatarConfig:
        typeof row?.avatar_config === 'string' ? row.avatar_config : null,
      bot: row?.account_kind === 'synthetic',
    };
  });
}

export function useSpacePeople(
  profileIds: Accessor<readonly string[]>
): Accessor<readonly SpacePerson[]> {
  const people = mapArray(profileIds, (id) => useSpacePerson(() => id));
  return createMemo(() =>
    people()
      .map((person) => person())
      .filter((person): person is SpacePerson => person !== null)
  );
}
