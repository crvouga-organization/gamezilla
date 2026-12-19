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
import { createMemo, createSignal, Show } from 'solid-js';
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
  library?: () => void;
}) {
  const words = useWordTilesLexicon(() => props.lexicon);
  const rules = wordTilesPuzzleContent.rules;
  const initial = createMemo(() => {
    if (words.state().status !== 'ready') return null;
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
      <Section purpose="navigation">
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
        lexicon={words.state()}
        onRetryLexicon={words.retry}
        onReturnToLibrary={props.library ?? props.close}
      />
    </>
  );
}
