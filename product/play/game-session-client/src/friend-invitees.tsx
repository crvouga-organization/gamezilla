import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  For,
  Show,
  untrack,
} from 'solid-js';
import type { FrameInvitee } from './game-frame-view-types';

type InviteeListProps = {
  listed: readonly FrameInvitee[];
  testId: string;
  children: (person: Accessor<FrameInvitee>) => JSX.Element;
};

function folded(value: string) {
  return value.trim().normalize('NFC').toLowerCase();
}

export function FriendInvitees(props: InviteeListProps) {
  const [query, setQuery] = createSignal<string>();
  const searchable = () => props.listed.length >= 5 || query() !== undefined;
  const results = createMemo(() => {
    const needle = folded(query() ?? '').replace(/^@/, '');
    if (!needle) return props.listed;
    return props.listed.filter((person) =>
      folded(person.plainName).includes(needle)
    );
  });
  createEffect(
    () => props.listed,
    (players) => {
      if (untrack(() => players.length < 5 && results().length === 0))
        setQuery(undefined);
    }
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
