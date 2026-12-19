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
  const searchable = () => props.listed.length >= 5;
  const [query, setQuery] = createSignal('');
  createEffect(searchable, (enabled) => {
    if (!enabled) setQuery('');
  });
  const results = createMemo(() => {
    if (!searchable()) return props.listed;
    const needle = folded(query()).replace(/^@/, '');
    if (!needle) return props.listed;
    return props.listed.filter((person) =>
      folded(person.plainName).includes(needle)
    );
  });
  return (
    <>
      <Show when={searchable()}>
        <Field
          meaning="search"
          accessibleName={t`Find a player`}
          placeholder={t`Find a player`}
          value={query()}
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
