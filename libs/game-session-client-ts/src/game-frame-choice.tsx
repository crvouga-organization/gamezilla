import {
  Entry,
  EntryOperation,
  type EntrySubject,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';

import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, Show } from 'solid-js';

export type FrameChoices = {
  readonly pending: Accessor<string | null>;
  readonly choose: (id: string, operation: () => Promise<void>) => void;
};

export function createFrameChoices(accepted?: () => void): FrameChoices {
  const [pending, setPending] = createSignal<string | null>(null);
  return {
    pending,
    choose: (id, operation) => {
      if (pending() !== null) return;
      setPending(id);
      void operation().then(
        () => {
          setPending(null);
          accepted?.();
        },
        () => setPending(null)
      );
    },
  };
}

/**
 * One choice as a row: pressing it sends the choice, shows it is on its
 * way, and holds every other row of the place until the room answers.
 */
export function FrameChoiceRow(props: {
  readonly choices: FrameChoices;
  /** The choice's handle (`game-session-white-bot`). */
  readonly id: string;
  /** What tells this choice from others sharing its handle (a person); the handle when absent. */
  readonly choice?: string | undefined;
  readonly title: JSX.Element;
  readonly caption?: JSX.Element | undefined;
  /** What a press does, in full, where the row shows a name alone. */
  readonly name?: string | undefined;
  readonly leading?: JSX.Element | undefined;
  readonly subject?: EntrySubject | undefined;
  /** The choice the seat or game holds now. */
  readonly selected?: boolean | undefined;
  readonly consequence?: 'destructive' | undefined;
  readonly disabled?: boolean | undefined;
  /** The choice opens a next step (a game, a setup): a chevron says so. */
  readonly navigates?: boolean | undefined;
  /** What a press does, marked at the row's end (a `MenuRowActionMark`). */
  readonly mark?: JSX.Element | undefined;
  readonly operation: () => Promise<void>;
}): JSX.Element {
  const key = (): string => props.choice ?? props.id;
  const sending = (): boolean => props.choices.pending() === key();
  return (
    <Entry
      behavior="choose"
      title={props.title}
      description={props.caption}
      name={props.name}
      identity={props.leading}
      subject={props.subject}
      selected={props.selected}
      consequence={props.consequence}
      control={
        <Show
          when={sending()}
          fallback={
            <Show when={props.navigates === true} fallback={props.mark}>
              <EntryOperation operation="visit" />
            </Show>
          }
        >
          <Loading scope="operation" />
        </Show>
      }
      disabled={props.disabled === true || props.choices.pending() !== null}
      run={() => props.choices.choose(key(), props.operation)}
      dataSet={{ testid: props.id }}
    />
  );
}
