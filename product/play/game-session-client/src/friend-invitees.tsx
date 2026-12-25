import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { usePlayerSearch } from '@product/spaces-client/use-player-search';
import type { JSX } from '@solidjs/web';
import { type Accessor, For, Show } from 'solid-js';
import type { FrameInvitee } from './game-frame-view-types';

type InviteeListProps = {
  listed: readonly FrameInvitee[];
  testId: string;
  children: (person: Accessor<FrameInvitee>) => JSX.Element;
};

export function FriendInvitees(props: InviteeListProps) {
  const { query, setQuery, searchable, results } = usePlayerSearch(
    () => props.listed,
    (person) => person.plainName,
    () => props.listed.length
  );
  return (
    <>
      <Show when={searchable()}>
        <Field
          meaning="search"
          accessibleName={t`Find a player`}
          placeholder={t`Find a player`}
          value={query() ?? ''}
          onEdit={setQuery}
          dataSet={{ testid: props.testId, sensitive: 'true' }}
        />
      </Show>
      <For
        each={results()}
        keyed={(person) => person.person}
        fallback={
          <Show when={searchable()}>
            <Narrative purpose="metadata" update="event">
              <Trans>No matching players</Trans>
            </Narrative>
          </Show>
        }
      >
        {props.children}
      </For>
    </>
  );
}
