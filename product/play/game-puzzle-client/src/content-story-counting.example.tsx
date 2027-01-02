import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { CountingTrack } from '@product/game-board-ui-client/fixtures/diagrams';
import type {
  PuzzleEditorProps,
  PuzzlePackPlayerProps,
  PuzzlePacksClient,
} from '@product/puzzle-draft-client/puzzle-packs-client';
import { StoryCountingPreview } from '@product/puzzle-workspace-client/content-story.example';
import type { JSX } from '@solidjs/web';

export const COUNTING = 'counting';

const targetOf = (definition: string): number =>
  Number(/^target:(\d+)$/.exec(definition)?.[1] ?? 0);

const NO_TARGET = {
  accepted: false,
  issues: [{ code: 'TARGET_REQUIRED', message: 'Choose a target first.' }],
} as const;

export const COUNTING_CONTENT: PuzzlePacks = {
  rulesVersion: 1,
  daily: [
    {
      firstNumber: 1,
      puzzleIds: ['first-counts-5', 'first-counts-7', 'first-counts-9'],
    },
  ],
  history: 'snapshots',
  rules: {
    validateDefinition: (definition) =>
      targetOf(definition) > 0
        ? { valid: true }
        : { valid: false, issues: NO_TARGET.issues },
    initial: (definition) =>
      targetOf(definition) > 0 ? { accepted: true, state: '0' } : NO_TARGET,
    validateState: () => ({ valid: true }),
    apply: (definition, state, action) => {
      const next = Number(state) + Number(action);
      return next > targetOf(definition)
        ? NO_TARGET
        : { accepted: true, state: String(next) };
    },
    complete: (definition, state) => Number(state) === targetOf(definition),
  },
  hint: (definition, state) =>
    Number(state) < targetOf(definition) ? '1' : null,
  statistics: (definition, state) => ({
    remaining: targetOf(definition) - Number(state),
  }),
};

function CountingPlayer(props: PuzzlePackPlayerProps): JSX.Element {
  const step = (size: number, label: string) => (
    <Action
      purpose="alternative"
      label={label}
      disabled={
        props.disabled ||
        Number(props.state) + size > targetOf(props.definition)
      }
      run={() => props.onAction(String(size))}
    />
  );
  return (
    <Section purpose="form">
      <CountingTrack
        target={targetOf(props.definition)}
        current={Number(props.state)}
        testId="story-counting-player"
      />
      {step(1, 'Take one step')}
      {step(2, 'Take two steps')}
    </Section>
  );
}

function CountingEditor(props: PuzzleEditorProps): JSX.Element {
  return (
    <Section purpose="form">
      <StoryCountingPreview definition={props.definition} />
      <Field
        meaning="number"
        label="Target"
        value={props.definition.slice('target:'.length)}
        limit={2}
        disabled={props.disabled}
        onEdit={(value) => props.onChange(`target:${value}`)}
      />
    </Section>
  );
}

export const COUNTING_CLIENT: PuzzlePacksClient = {
  cues: () => [],
  Player: CountingPlayer,
  Preview: StoryCountingPreview,
  frame: { stats: { remaining: () => 'Steps left' }, turnStatus: () => null },
  authoring: {
    initialDefinition: () => 'target:',
    Editor: CountingEditor,
    readable: (definition) => targetOf(definition) > 0,
  },
};
