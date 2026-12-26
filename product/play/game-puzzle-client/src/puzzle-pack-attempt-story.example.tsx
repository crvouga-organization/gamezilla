import type { PuzzleMoveTarget } from '@platform/turn-game-shared/game-puzzle-packs';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { PuzzlePackAttemptPlace } from '@product/puzzle-draft-client/content-places';
import type { PuzzlePacksFrame } from '@product/puzzle-draft-client/puzzle-packs-client';
import type { JSX } from '@solidjs/web';
import { createSignal, Show, untrack } from 'solid-js';
import { fn } from 'storybook/test';
import {
  attemptFigures,
  type FigureSource,
} from './puzzle-pack-attempt-figures';
import {
  type AttemptFigure,
  type ContentAttemptPack,
  PuzzlePackStageScreenView,
  type PuzzlePackStageScreenViewProps,
} from './puzzle-pack-stage-screen-view';

export function storyFigures(
  source: FigureSource,
  definition: string,
  state: string
): readonly AttemptFigure[] {
  return attemptFigures(source, definition, state);
}

export const ATTEMPT_STORY_ARGS = {
  status: 'ready',
  place: { screen: 'attempt' },
  onOpen: fn(),
  attempt: {
    id: 'a77e0000-0000-4000-8000-000000000001',
    sourceId: '7c1e0a00-0000-4000-8000-000000000001',
    packRevisionId: null,
    title: 'Count to seven',
    difficulty: 'Easy',
    description: 'Reach seven exactly, one or two steps at a time.',
  },
  playtest: false,
  saving: false,
  changeError: null,
  complete: false,
  rulesChanged: false,
  unopenable: false,
  onRetryChange: fn(),
  onReturnToLibrary: fn(),
} satisfies PuzzlePackStageScreenViewProps;

export const ATTEMPT_STORY_PARAMETERS = {
  appRouter: true,
  controls: {
    exclude: [
      'denial',
      'place',
      'attempt',
      'player',
      'controls',
      'wayOn',
      'keptPositions',
      'confirms',
    ],
  },
} as const;

export type StoryPackPuzzle = {
  readonly title: string;
  readonly difficulty: string;
  readonly description: string;
  readonly pack: ContentAttemptPack | null;
};

export function StoryPackActions(props: {
  readonly next?: { title: string; open: () => void } | undefined;
  readonly onOverview?: (() => void) | undefined;
  readonly overview?: string | undefined;
}): JSX.Element {
  return (
    <>
      <Show when={props.next}>
        {(next) => (
          <Action
            purpose="primary"
            scope="step"
            task="next-puzzle"
            label={`Next puzzle: ${next().title}`}
            run={next().open}
            dataSet={{ testid: 'content-next-puzzle' }}
          />
        )}
      </Show>
      <Action
        scope="step"
        purpose="alternative"
        task="coordinates"
        label={props.overview ?? 'Pack overview'}
        run={() => props.onOverview?.()}
      />
    </>
  );
}

function StoryPackAttemptControls(props: {
  readonly disabled: boolean;
  readonly played: boolean;
}): JSX.Element {
  return (
    <Section purpose="commands">
      <Action
        scope="item"
        purpose="alternative"
        task="undo-move"
        run={() => undefined}
        label="Undo"
        disabled={props.disabled || !props.played}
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

function storyAttempt(puzzle: StoryPackPuzzle) {
  return {
    id: 'a77e0000-0000-4000-8000-0000000000b1',
    sourceId: '7c1e0a00-0000-4000-8000-0000000000b1',
    packRevisionId:
      puzzle.pack === null ? null : '7c1e0a00-0000-4000-8000-0000000000b2',
    title: puzzle.title,
    difficulty: puzzle.difficulty,
    description: puzzle.description,
  };
}

export function StoryPackAttempt(props: {
  readonly puzzle: StoryPackPuzzle;
  readonly complete?: boolean | undefined;
  readonly saving?: boolean | undefined;
  readonly next?: { title: string; open: () => void } | undefined;
  readonly disabled?: boolean | undefined;
  readonly played?: boolean | undefined;
  readonly player: JSX.Element;
  readonly support?: JSX.Element;
  readonly controls?: JSX.Element;
  readonly replay?: JSX.Element;
  readonly wayOn?: JSX.Element;
  readonly figures?: readonly AttemptFigure[] | undefined;
  readonly figuresPlacement?: PuzzlePacksFrame['figuresPlacement'];
  readonly moveTarget?: PuzzleMoveTarget | null | undefined;
  readonly solvedBefore?: boolean | undefined;
  readonly place?: PuzzlePackAttemptPlace['screen'] | undefined;
}): JSX.Element {
  const [place, setPlace] = createSignal<PuzzlePackAttemptPlace>({
    screen: untrack(() => props.place) ?? 'attempt',
  });
  return (
    <PuzzlePackStageScreenView
      status="ready"
      place={place()}
      onOpen={setPlace}
      figures={props.figures}
      figuresPlacement={props.figuresPlacement}
      moveTarget={props.moveTarget}
      attempt={storyAttempt(props.puzzle)}
      pack={props.puzzle.pack}
      playtest={false}
      saving={props.saving === true}
      changeError={null}
      complete={props.complete === true}
      solvedBefore={props.solvedBefore}
      rulesChanged={false}
      unopenable={false}
      player={props.player}
      support={props.support}
      replay={props.replay}
      wayOn={
        props.wayOn ?? (
          <StoryPackActions next={props.complete ? props.next : undefined} />
        )
      }
      controls={
        props.controls ?? (
          <StoryPackAttemptControls
            disabled={props.disabled === true}
            played={props.played !== false}
          />
        )
      }
      onRetryChange={fn()}
      onReturnToLibrary={fn()}
    />
  );
}
