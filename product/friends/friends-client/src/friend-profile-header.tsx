import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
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

/** Keep the moderated name in place while availability resolves. */
export function FriendProfileHeader(props: {
  readonly profile: FriendProfile;
  /** Undefined until it is known, when its line stays empty; null has no line. */
  readonly joinedAt: string | null | undefined;
  /** What they are doing now, under the name. */
  readonly status?: JSX.Element | undefined;
  /** Use the date's line to announce a pending presence check. */
  readonly held?: boolean | undefined;
}): JSX.Element {
  const label = usePersonLabel();
  const handle = createMemo(() => label(props.profile));
  const joined = useMonthLabel(() => props.joinedAt ?? null);

  return (
    <>
      <Heading
        purpose="identity"
        testId={Handles.friendUserUsername}
        name={handle()}
      />
      <Section purpose="biography" dataSet={{ kind: 'profile-facts' }}>
        <Show
          when={props.held !== true}
          fallback={
            <Narrative purpose="metadata" update="event">
              <Trans>Checking availability…</Trans>
            </Narrative>
          }
        >
          <Show when={props.joinedAt !== null}>
            <Narrative purpose="metadata">
              <Show when={joined()} fallback={HELD_LINE}>
                {(month) => <Trans>Joined {month()}</Trans>}
              </Show>
            </Narrative>
          </Show>
        </Show>
        {props.status}
      </Section>
    </>
  );
}
