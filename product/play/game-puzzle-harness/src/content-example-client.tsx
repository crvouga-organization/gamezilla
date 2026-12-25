import type { PuzzleContent } from '@platform/turn-game-shared/puzzle-content';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { ContentExperience } from '@product/game-puzzle-client/content-experience';
import type { ContentSection } from '@product/game-puzzle-client/content-places';
import type {
  PuzzleContentClient,
  PuzzleEditorProps,
  PuzzlePlayerProps,
} from '@product/game-puzzle-client/puzzle-content-client';
import {
  SpacesNavProvider,
  useSpacesNavBack,
} from '@product/spaces-client/spaces-nav-context';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import { examplePuzzleContent } from './example-app-rules';

function CountingEditor(props: PuzzleEditorProps): JSX.Element {
  return (
    <Field
      meaning="text"
      label="Target"
      value={props.definition.slice(7)}
      limit={1}
      disabled={props.disabled}
      onEdit={(value) => props.onChange(`target:${value}`)}
    />
  );
}

function CountingPlayer(props: PuzzlePlayerProps): JSX.Element {
  const canStep = (action: string): boolean =>
    examplePuzzleContent.rules.apply(props.definition, props.state, action)
      .accepted;
  return (
    <Section purpose="form">
      <Narrative purpose="body" update="event">
        {props.state}
      </Narrative>
      <Action
        purpose="alternative"
        label="Take one step"
        disabled={props.disabled || !canStep('step1')}
        run={() => props.onAction('step1')}
        dataSet={{ testid: 'counting-step-one' }}
      />
      <Action
        purpose="alternative"
        label="Take two steps"
        disabled={props.disabled || !canStep('step2')}
        run={() => props.onAction('step2')}
        dataSet={{ testid: 'counting-step-two' }}
      />
    </Section>
  );
}

export const countingContentClient: PuzzleContentClient = {
  cues: () => [],
  Player: CountingPlayer,
  frame: { stats: { remaining: () => 'Steps left' }, turnStatus: () => null },
  authoring: { initialDefinition: () => 'target:', Editor: CountingEditor },
};

function ExampleBack(): JSX.Element {
  const back = useSpacesNavBack();
  return (
    <Action
      purpose="support"
      label="Back"
      run={() => back()?.()}
      dataSet={{ testid: Handles.navBack }}
    />
  );
}

const SECTIONS: readonly {
  section: ContentSection;
  screen: string;
  title: string;
}[] = [
  { section: 'play', screen: 'puzzle-library', title: 'Play puzzles' },
  { section: 'build', screen: 'puzzle-build', title: 'Build puzzles' },
  { section: 'history', screen: 'puzzle-history', title: 'History and stats' },
];

function ExampleChoices(props: {
  onChoose: (section: ContentSection) => void;
}): JSX.Element {
  return (
    <Section purpose="actions" dataSet={{ testid: Handles.gameChoices }}>
      <For each={SECTIONS}>
        {(entry) => (
          <Action
            purpose="alternative"
            label={entry.title}
            run={() => props.onChoose(entry.section)}
            dataSet={{ testid: Handles.gameChoice(entry.screen) }}
          />
        )}
      </For>
    </Section>
  );
}

export function ContentExampleClient(props: {
  gameId: string;
  title: string;
  content: PuzzleContent;
  client: PuzzleContentClient;
}): JSX.Element {
  const [section, setSection] = createSignal<ContentSection | null>(null);
  return (
    <SpacesNavProvider>
      <ExampleBack />
      <Show
        when={section()}
        keyed
        fallback={<ExampleChoices onChoose={setSection} />}
      >
        {(open) => (
          <ContentExperience
            gameId={props.gameId}
            title={props.title}
            content={props.content}
            client={props.client}
            section={open}
            onBack={() => setSection(null)}
          />
        )}
      </Show>
    </SpacesNavProvider>
  );
}
