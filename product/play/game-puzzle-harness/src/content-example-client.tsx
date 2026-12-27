import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { ContentSection } from '@product/game-puzzle-client/content-places';
import type {
  PuzzleEditorProps,
  PuzzlePackPlayerProps,
  PuzzlePacksClient,
} from '@product/game-puzzle-client/puzzle-packs-client';
import { PuzzlePacksExperience } from '@product/game-puzzle-client/puzzle-packs-experience';
import {
  SpacesNavProvider,
  useSpacesNavBack,
} from '@product/spaces-client/spaces-nav-context';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import { examplePuzzlePacks } from './example-app-rules';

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

function CountingPlayer(props: PuzzlePackPlayerProps): JSX.Element {
  const canStep = (action: string): boolean =>
    examplePuzzlePacks.rules.apply(props.definition, props.state, action)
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

export const countingContentClient: PuzzlePacksClient = {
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
  { section: 'play', screen: 'puzzle-library', title: 'Puzzle Packs' },
  { section: 'daily', screen: 'puzzle-daily', title: 'Daily Puzzle' },
  { section: 'build', screen: 'puzzle-build', title: 'Build puzzles' },
  { section: 'history', screen: 'puzzle-history', title: 'History and stats' },
];

function ExampleChoices(props: {
  daily: boolean;
  onChoose: (section: ContentSection) => void;
}): JSX.Element {
  return (
    <Section purpose="actions" dataSet={{ testid: Handles.gameChoices }}>
      <For
        each={SECTIONS.filter(
          ({ section }) => props.daily || section !== 'daily'
        )}
      >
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
  content: PuzzlePacks;
  client: PuzzlePacksClient;
}): JSX.Element {
  const [section, setSection] = createSignal<ContentSection | null>(null);
  return (
    <SpacesNavProvider>
      <ExampleBack />
      <Show
        when={section()}
        keyed
        fallback={
          <ExampleChoices
            daily={props.content.daily !== undefined}
            onChoose={setSection}
          />
        }
      >
        {(open) => (
          <PuzzlePacksExperience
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
