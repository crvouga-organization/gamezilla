import type { ContentBody } from '@product/game-puzzle-shared/content-types';
import { CountingTrack } from '@platform/game-board-ui-client/diagrams';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Heading,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For } from 'solid-js';

export const COUNTING_BODY: ContentBody = {
  title: 'Count to seven',
  description: 'Reach seven exactly, one or two steps at a time.',
  difficulty: 'Easy',
  definition: 'target:7',
};

export function StoryCountingPlayer(props: {
  count: number;
  disabled?: boolean;
}): JSX.Element {
  const [count, setCount] = createSignal(() => props.count);
  return (
    <Section purpose="form">
      <CountingTrack
        target={7}
        current={count()}
        testId="story-counting-player"
      />
      <Narrative purpose="body" update="event">
        Current count: {count()} of 7
      </Narrative>
      <Action
        purpose="alternative"
        run={() => setCount((value) => Math.min(7, value + 1))}
        label="Take one step"
        disabled={props.disabled || count() + 1 > 7}
      />
      <Action
        purpose="alternative"
        run={() => setCount((value) => Math.min(7, value + 2))}
        label="Take two steps"
        disabled={props.disabled || count() + 2 > 7}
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
  const [target, setTarget] = createSignal(() => props.target);
  const shown = createMemo<number>((previous) => {
    const parsed = Number(target());
    return parsed > 0
      ? parsed
      : (previous ?? Math.max(1, Number(props.target) || 1));
  });
  return (
    <Section purpose="form">
      <CountingTrack target={shown()} testId="story-counting-board" />
      <Narrative purpose="body">
        Choose a target to reach in steps of one or two.
      </Narrative>
      <Field
        meaning="number"
        label="Target"
        value={target()}
        limit={1}
        disabled={props.disabled}
        onEdit={setTarget}
      />
    </Section>
  );
}

export function StoryCountingPack(): JSX.Element {
  return (
    <Section purpose="form">
      <Heading purpose="topic">Weekend counts</Heading>
      <For each={[5, 7, 9]}>
        {(target) => (
          <Section purpose="unit">
            <Phrase purpose="listing">Count to {target}</Phrase>
            <Phrase purpose="description">
              {target === 9 ? 'Draft' : 'Published'}
            </Phrase>
            <CountingTrack
              target={target}
              testId={`story-pack-track-${target}`}
            />
          </Section>
        )}
      </For>
    </Section>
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
      <Action
        purpose="alternative"
        run={() => undefined}
        label="Open playtest"
        disabled={!props.started}
        dataSet={{ testid: 'content-open-playtest' }}
      />
    </Section>
  );
}
