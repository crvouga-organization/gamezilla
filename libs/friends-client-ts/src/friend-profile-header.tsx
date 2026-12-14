import type { FriendProfile } from '@libs/friends-shared-ts/friends-types';
import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { usernameLabel } from '@libs/moderation-shared-ts/display';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { dateTimeFormat } from '@pkgs/intl-format-client-ts/intl-format';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';

function useMonthLabel(at: () => string | null): () => string | null {
  const { i18n } = useLingui();
  return () => {
    const value = at();
    const date = value === null ? null : new Date(value);
    if (date === null || Number.isNaN(date.getTime())) return null;
    return dateTimeFormat(i18n().locale, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  };
}

/**
 * Another person's name, the words beside their picture: the handle and when
 * they joined (or, live, the room they are in).
 */
export function FriendProfileHeader(props: {
  readonly profile: FriendProfile;
  readonly joinedAt?: string | null | undefined;
  /** What they are doing now, under the name. */
  readonly status?: JSX.Element | undefined;
}): JSX.Element {
  const moderation = useModeration();
  const handle = createMemo(() => {
    const label = usernameLabel(
      moderation(),
      props.profile.username,
      props.profile.userId
    );
    return label.length > 0 ? label : props.profile.userId.slice(0, 8);
  });
  const joined = useMonthLabel(() => props.joinedAt ?? null);

  return (
    <>
      <Heading
        purpose="identity"
        testId={Handles.friendUserUsername}
        name={handle()}
      />
      <Show when={joined()}>
        {(month) => (
          <Narrative purpose="metadata">
            <Trans>Joined {month()}</Trans>
          </Narrative>
        )}
      </Show>
      {props.status}
    </>
  );
}
