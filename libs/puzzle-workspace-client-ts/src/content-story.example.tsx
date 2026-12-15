import type { ContentBody } from '@libs/game-puzzle-shared-ts/content-types';
import { CountingTrack } from '@pkgs/game-board-ui-client-ts/diagrams';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export const COUNTING_BODY: ContentBody = {
  title: 'Count to seven',
  description: 'Reach seven exactly, one or two steps at a time.',
  difficulty: 'Easy',
  definition: 'target:7',
};

export function StoryCountingPlayer(props: {
  state: string;
  disabled?: boolean;
}): JSX.Element {
  return (
    <Section purpose="form">
      <Narrative purpose="body" update="event">
        {props.state}
      </Narrative>
      <Action
        run={() => undefined}
        label="Take one step"
        disabled={props.disabled}
      />
      <Action
        purpose="alternative"
        run={() => undefined}
        label="Take two steps"
        disabled={props.disabled}
      />
    </Section>
  );
}

export function StoryCountingPreview(props: {
  definition: string;
}): JSX.Element {
  const target = () =>
    Math.max(1, Number(/^target:(\d+)$/.exec(props.definition)?.[1] ?? 1));
  return <CountingTrack target={target()} testId="story-counting-preview" />;
}
export function StoryCountingEditor(props: {
  target: string;
  disabled?: boolean;
}): JSX.Element {
  return (
    <Field
      meaning="number"
      label="Target"
      value={props.target}
      limit={1}
      disabled={props.disabled}
      onEdit={() => undefined}
    />
  );
}

export function StoryDraftHistory(props: { disabled?: boolean }): JSX.Element {
  return (
    <Section purpose="commands">
      <Action
        scope="item"
        purpose="alternative"
        task="undo"
        run={() => undefined}
        label="Undo"
        disabled={props.disabled}
      />
      <Action
        scope="item"
        purpose="alternative"
        task="redo"
        run={() => undefined}
        label="Redo"
        disabled
      />
    </Section>
  );
}

export function StoryPlaytest(props: {
  disabled?: boolean;
  next?: boolean;
  again?: boolean;
  started?: boolean;
}): JSX.Element {
  return (
    <Section purpose="description">
      <Action
        run={() => undefined}
        label={
          props.again === true && props.next !== true
            ? 'Playtest again'
            : 'Start playtest'
        }
        purpose={props.next ? 'primary' : 'alternative'}
        scope={props.next ? 'step' : 'item'}
        disabled={props.disabled}
        dataSet={{ testid: 'content-start-playtest' }}
      />
      <Show when={props.started}>
        <Action
          purpose="alternative"
          run={() => undefined}
          label="Open playtest"
          dataSet={{ testid: 'content-open-playtest' }}
        />
      </Show>
    </Section>
  );
}
