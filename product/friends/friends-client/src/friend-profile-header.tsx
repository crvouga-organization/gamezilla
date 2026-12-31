import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import type { FriendProfile } from '@product/friends-shared/friends-types';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { usePersonLabel } from './use-person-label';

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

const HELD_LINE = '\u00a0';

/**
 * Another person's name, the words beside their picture: the handle and when
 * they joined (or, live, the room they are in).
 */
export function FriendProfileHeader(props: {
  readonly profile: FriendProfile;
  /** Undefined until it is known, when its line stays empty; null has no line. */
  readonly joinedAt: string | null | undefined;
  /** What they are doing now, under the name. */
  readonly status?: JSX.Element | undefined;
  /** True until every line is known, so the words arrive at their final height. */
  readonly held?: boolean | undefined;
}): JSX.Element {
  const label = usePersonLabel();
  const handle = createMemo(() => label(props.profile));
  const joined = useMonthLabel(() => props.joinedAt ?? null);

  return (
    <Show when={props.held !== true}>
      <Heading
        purpose="identity"
        testId={Handles.friendUserUsername}
        name={handle()}
      />
      <Show when={props.joinedAt !== null}>
        <Narrative purpose="metadata">
          <Show when={joined()} fallback={HELD_LINE}>
            {(month) => <Trans>Joined {month()}</Trans>}
          </Show>
        </Narrative>
      </Show>
      {props.status}
    </Show>
  );
}
