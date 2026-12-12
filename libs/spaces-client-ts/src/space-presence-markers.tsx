import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Phrase } from '@pkgs/ui-root-client-ts/semantic-content';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';

/** Presence observations for the harness, outside the visible interface. */
export function SpacePresenceMarkers(props: {
  /** The observations can be told yet. */
  readonly known: boolean;
  readonly activity: string;
  readonly people: readonly string[];
  readonly idle: readonly string[];
}): JSX.Element {
  return (
    <Show when={props.known}>
      <StackVertical hidden aria-hidden>
        <Phrase purpose="body" testId={Handles.spaceOwnActivity}>
          {props.activity}
        </Phrase>
        <For each={props.people}>
          {(id) => (
            <Phrase purpose="body" testId={Handles.spacePerson(id)}>
              1
            </Phrase>
          )}
        </For>
        <For each={props.idle}>
          {(id) => (
            <Phrase purpose="body" testId={Handles.spaceMemberIdle(id)}>
              1
            </Phrase>
          )}
        </For>
      </StackVertical>
    </Show>
  );
}
