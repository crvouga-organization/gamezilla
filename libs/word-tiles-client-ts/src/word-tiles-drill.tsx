import {
  type PlacedLetter,
  parseAction,
} from '@libs/word-tiles-shared-ts/word-tiles-action';
import { evaluatePlacement } from '@libs/word-tiles-shared-ts/word-tiles-placement';
import type { WordTilesPosition } from '@libs/word-tiles-shared-ts/word-tiles-position';
import {
  encodePuzzle,
  type WordTilesPuzzle,
  withinInventory,
  wordTilesPuzzleContent,
} from '@libs/word-tiles-shared-ts/word-tiles-puzzle';
import type { ScoringPlay } from '@libs/word-tiles-shared-ts/word-tiles-review';
import { changeSetting } from '@libs/word-tiles-shared-ts/word-tiles-settings';
import { t } from '@lingui/core/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createMemo, createSignal, Show } from 'solid-js';
import type { WordTilesDraft } from './word-tiles-draft';
import { WordTilesPuzzlePlayerView } from './word-tiles-puzzle-player-view';

function placementPuzzle(
  position: WordTilesPosition,
  placed: readonly PlacedLetter[],
  target: number
): WordTilesPuzzle {
  return {
    board: position.board,
    lexicon: position.lexicon,
    ruleset: changeSetting(position.ruleset, 'strict') ?? position.ruleset,
    rack: placed
      .map((tile) => (tile.blank ? '?' : tile.letter))
      .sort()
      .join(''),
    target,
  };
}

export function practicePuzzle(play: ScoringPlay) {
  const action = parseAction(play.action);
  if (action?.kind !== 'place') return null;
  const puzzle = placementPuzzle(play.before, action.placed, play.score.total);
  return withinInventory(puzzle) ? puzzle : null;
}

export function suggestedPlacement(position: WordTilesPosition, text: string) {
  const action = parseAction(text);
  if (action?.kind !== 'place') return null;
  const score = evaluatePlacement(
    position.board,
    action.placed,
    position.ruleset
  );
  if (!score.ok) return null;
  const puzzle = placementPuzzle(position, action.placed, score.score.total);
  return {
    words: score.score.words.map((word) => word.word).join(' + '),
    points: score.score.total,
    board: score.board,
    definition: encodePuzzle(puzzle),
    bingo: puzzle.rack.length === 7,
  };
}

export function WordTilesDrill(props: {
  definition: string;
  lexicon: WordTilesDraft['lexicon'];
  close: () => void;
  library?: () => void;
}) {
  const rules = wordTilesPuzzleContent.rules;
  const initial = createMemo(() => {
    if (props.lexicon.state().status !== 'ready') return null;
    const start = rules.initial(props.definition);
    return start.accepted ? start.state : null;
  });
  const [attempt, setState] = createSignal<string | null>(null);
  const state = () => attempt() ?? initial() ?? '';
  function play(action: string) {
    const next = rules.apply(props.definition, state(), action);
    if (next.accepted) setState(next.state);
  }
  return (
    <>
      <Section purpose="boardControls">
        <Action
          purpose="alternative"
          label={props.library ? t`Back to puzzle` : t`Back to review`}
          run={props.close}
        />
        <Show when={initial() !== null}>
          <Action
            purpose="alternative"
            label={props.library ? t`Retry today’s puzzle` : t`Reset drill`}
            run={() => {
              setState(null);
            }}
          />
        </Show>
      </Section>
      <WordTilesPuzzlePlayerView
        definition={props.definition}
        state={state()}
        disabled={initial() === null}
        onAction={play}
        lexicon={props.lexicon.state()}
        onRetryLexicon={props.lexicon.retry}
        onReturnToLibrary={props.library ?? props.close}
      />
    </>
  );
}
