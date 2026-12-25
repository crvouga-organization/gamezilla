import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Section } from '@platform/ui-semantic-client/semantic-section';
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
          purpose="primary"
          scope="step"
          run={() => undefined}
          label="Continue"
          task="play"
        />
      </Show>
      <Action
        scope="step"
        run={() => undefined}
        label={props.continuing ? 'Start over' : 'Play'}
        task={props.continuing ? undefined : 'play'}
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
      note="This puzzle was continued in more than one place, so each position was saved. Choose one to carry on from; the others stay saved."
    >
      <Entry behavior="choose" title="Saved position 1" run={() => undefined} />
      <Entry
        behavior="read"
        title="Saved position 2"
        value="On the board"
        disabled
      />
    </Collection>
  );
}
