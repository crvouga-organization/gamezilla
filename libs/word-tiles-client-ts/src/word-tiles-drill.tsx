import { parseAction } from '@libs/word-tiles-shared-ts/word-tiles-action';
import { evaluatePlacement } from '@libs/word-tiles-shared-ts/word-tiles-placement';
import type { WordTilesPosition } from '@libs/word-tiles-shared-ts/word-tiles-position';
import {
  encodePuzzle,
  wordTilesPuzzleContent,
} from '@libs/word-tiles-shared-ts/word-tiles-puzzle';
import { t } from '@lingui/core/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createSignal, Show, untrack } from 'solid-js';
import { useWordTilesLexicon } from './use-word-tiles-lexicon';
import { WordTilesPuzzlePlayerView } from './word-tiles-puzzle-player-view';

export function suggestedPlacement(position: WordTilesPosition, text: string) {
  const action = parseAction(text);
  if (action?.kind !== 'place') return null;
  const score = evaluatePlacement(
    position.board,
    action.placed,
    position.ruleset
  );
  if (!score.ok) return null;
  const rack = action.placed
    .map((tile) => (tile.blank ? '?' : tile.letter))
    .sort()
    .join('');
  const definition = encodePuzzle({
    board: position.board,
    lexicon: position.lexicon,
    ruleset: position.ruleset,
    rack,
    target: score.score.total,
  });
  return {
    words: score.score.words.map((word) => word.word).join(' + '),
    points: score.score.total,
    board: score.board,
    definition,
    bingo: rack.length === 7,
  };
}

export function WordTilesDrill(props: {
  definition: string;
  lexicon: string;
  close: () => void;
}) {
  const words = useWordTilesLexicon(() => props.lexicon);
  const rules = wordTilesPuzzleContent.rules;
  const initial = untrack(() => rules.initial(props.definition));
  const [state, setState] = createSignal(initial.accepted ? initial.state : '');
  function play(action: string) {
    const next = rules.apply(props.definition, state(), action);
    if (next.accepted) setState(next.state);
  }
  return (
    <>
      <Section purpose="navigation">
        <Action
          purpose="alternative"
          label={t`Back to review`}
          run={props.close}
        />
        <Show when={initial.accepted}>
          <Action
            purpose="alternative"
            label={t`Reset drill`}
            run={() => {
              if (initial.accepted) setState(initial.state);
            }}
          />
        </Show>
      </Section>
      <WordTilesPuzzlePlayerView
        definition={props.definition}
        state={state()}
        disabled={false}
        onAction={play}
        lexicon={words.state()}
        onRetryLexicon={words.retry}
        onReturnToLibrary={props.close}
      />
    </>
  );
}
