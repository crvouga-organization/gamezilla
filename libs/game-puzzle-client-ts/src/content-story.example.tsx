import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export function StoryStartAttempt(props: {
  continuing?: boolean;
  disabled?: boolean;
}): JSX.Element {
  return (
    <Section purpose="form">
      <Show when={props.continuing}>
        <Action
          scope="step"
          run={() => undefined}
          label="Continue saved attempt"
          task="play"
        />
      </Show>
      <Action
        scope="step"
        run={() => undefined}
        label="Start a new attempt"
        purpose={props.continuing ? 'alternative' : 'primary'}
        disabled={props.disabled}
      />
    </Section>
  );
}

export function StoryAttemptControls(props: {
  disabled?: boolean;
}): JSX.Element {
  return (
    <Section purpose="commands">
      <Action
        scope="item"
        purpose="alternative"
        task="undo-move"
        run={() => undefined}
        label="Undo"
        disabled={props.disabled}
      />
      <Action
        scope="item"
        purpose="alternative"
        task="redo-move"
        run={() => undefined}
        label="Redo"
        disabled
      />
      <Action
        scope="item"
        purpose="alternative"
        task="restart-attempt"
        run={() => undefined}
        label="Restart"
        disabled={props.disabled}
      />
    </Section>
  );
}

export function StoryKeptPositions(): JSX.Element {
  return (
    <Collection
      scope="topic"
      title="Saved positions"
      note="Choose a saved position to continue. Your other positions stay kept."
    >
      <Entry
        behavior="choose"
        title="Saved position 1"
        value="Kept"
        run={() => undefined}
      />
      <Entry
        behavior="read"
        title="Saved position 2"
        value="Current"
        disabled
      />
    </Collection>
  );
}
