import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import type { FrameInvitee } from './game-frame-view-types';

type InviteeListProps = {
  listed: readonly FrameInvitee[];
  testId: string;
  children: (person: FrameInvitee) => JSX.Element;
};

function folded(value: string) {
  return value.trim().normalize('NFC').toLowerCase();
}

export function FriendInvitees(props: InviteeListProps) {
  const searchable = () => props.listed.length >= 5;
  return (
    <Show
      when={searchable()}
      fallback={<For each={props.listed}>{props.children}</For>}
    >
      <SearchInvitees listed={props.listed} testId={props.testId}>
        {props.children}
      </SearchInvitees>
    </Show>
  );
}

function SearchInvitees(props: InviteeListProps) {
  const [query, setQuery] = createSignal('');
  const results = createMemo(() => {
    const needle = folded(query()).replace(/^@/, '');
    if (!needle) return props.listed;
    return props.listed.filter((person) =>
      folded(person.plainName).includes(needle)
    );
  });
  return (
    <>
      <Field
        meaning="search"
        accessibleName={t`Find a player`}
        placeholder={t`Find a player`}
        value={query()}
        onEdit={setQuery}
        dataSet={{ testid: props.testId, sensitive: 'true' }}
      />
      <For
        each={results()}
        fallback={
          <Narrative purpose="metadata" update="event">
            <Trans>No matching players</Trans>
          </Narrative>
        }
      >
        {props.children}
      </For>
    </>
  );
}
