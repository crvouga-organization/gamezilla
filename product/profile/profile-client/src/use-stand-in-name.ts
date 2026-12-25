import { useModeration } from '@product/moderation-client/moderation-context';
import { displayUsername } from '@product/moderation-shared/display';
import type { ProfileRow } from '@product/profile-shared/profile-row-sql';
import { type Accessor, createMemo } from 'solid-js';

export function useStandInName(
  row: Accessor<ProfileRow | null>
): Accessor<string | null> {
  const moderation = useModeration();
  return createMemo(() => {
    const current = row();
    if (current === null) return null;
    const shown = displayUsername(moderation(), current.username, current.id);
    return shown.masked ? shown.text : null;
  });
}
