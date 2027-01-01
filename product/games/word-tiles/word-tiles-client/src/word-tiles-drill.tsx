import { t } from '@lingui/core/macro';
import {
  Action,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  type PlacedLetter,
  parseAction,
} from '@product/word-tiles-shared/word-tiles-action';
import { evaluatePlacement } from '@product/word-tiles-shared/word-tiles-placement';
import type { WordTilesPosition } from '@product/word-tiles-shared/word-tiles-position';
import {
  encodePuzzle,
  type WordTilesPuzzle,
  withinInventory,
  wordTilesPuzzlePacks,
} from '@product/word-tiles-shared/word-tiles-puzzle';
import type { ScoringPlay } from '@product/word-tiles-shared/word-tiles-review';
import { changeSetting } from '@product/word-tiles-shared/word-tiles-settings';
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

type WordTilesDrillProps = {
  definition: string;
  lexicon: WordTilesDraft['lexicon'];
  close: () => void;
};

export function WordTilesDrill(props: WordTilesDrillProps) {
  const rules = wordTilesPuzzlePacks.rules;
  const initial = createMemo(() => {
    if (props.lexicon.state().status !== 'ready') return null;
    const start = rules.initial(props.definition);
    return start.accepted ? start.state : null;
  });
  const [attempt, setState] = createSignal<string | null>(null);
  const [round, setRound] = createSignal(1);
  const back = useContinuation({ reveal: true });
  const state = () => attempt() ?? initial() ?? '';
  function play(action: string) {
    const next = rules.apply(props.definition, state(), action);
    if (!next.accepted) return;
    setState(next.state);
    if (rules.complete(props.definition, next.state)) back.resume();
  }
  return (
    <>
      <Section
        purpose="boardControls"
        dataSet={{ 'panel-id': 'word-review-drill' }}
      >
        <Action
          purpose="alternative"
          label={t`Back to review`}
          continuation={back}
          run={props.close}
        />
        <Show when={initial() !== null}>
          <Action
            purpose="alternative"
            label={t`Reset drill`}
            run={() => {
              setState(null);
              setRound((current) => current + 1);
            }}
          />
        </Show>
      </Section>
      <Show when={round()} keyed>
        {(_round) => (
          <WordTilesPuzzlePlayerView
            drill
            definition={props.definition}
            context={{ kind: 'standalone', shellOffersWayOn: true }}
            state={state()}
            disabled={initial() === null}
            onAction={play}
            lexicon={props.lexicon.state()}
            onRetryLexicon={props.lexicon.retry}
            onReturnToLibrary={props.close}
          />
        )}
      </Show>
    </>
  );
}
