import { t } from '@lingui/core/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { WordPosition } from '@product/game-board-ui-client/letters';
import {
  type PuzzlePackPlayerProps,
  type PuzzlePreviewProps,
  usePuzzleLibraryNavigation,
} from '@product/game-puzzle-client/puzzle-packs-client';
import {
  readPuzzle,
  type WordTilesPuzzle,
} from '@product/word-tiles-shared/word-tiles-puzzle';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { useWordTilesLexicon } from './use-word-tiles-lexicon';
import { newCandidate } from './word-tiles-candidate';
import { boardCells } from './word-tiles-cells';
import { DailyPuzzlesLink } from './word-tiles-daily-puzzles-link';
import {
  framePosition,
  WordTilesPuzzlePlayerView,
} from './word-tiles-puzzle-player-view';

/** Word challenge: the shared player keeps the attempt; this board makes each move. */
export function WordTilesPuzzlePlayer(
  props: PuzzlePackPlayerProps
): JSX.Element {
  const openLibrary = usePuzzleLibraryNavigation();
  const puzzle = createMemo(() => readPuzzle(props.definition));
  const lexicon = useWordTilesLexicon(() => {
    const read = puzzle();
    return read.valid ? read.value.lexicon : '';
  });
  const disabled = () => props.disabled || props.readOnly === true;
  return (
    <DailyPuzzlesLink
      disabled={disabled() || props.context?.kind === 'playtest'}
      library={openLibrary}
    >
      <WordTilesPuzzlePlayerView
        definition={props.definition}
        state={props.state}
        disabled={disabled()}
        onAction={props.onAction}
        pathPreview={props.pathPreview}
        context={props.context}
        onReturnToLibrary={openLibrary}
        lexicon={lexicon.state()}
        onRetryLexicon={lexicon.retry}
      />
    </DailyPuzzlesLink>
  );
}

/** The board, rack and target, without any moves. */
export function WordTilesPuzzlePreview(props: PuzzlePreviewProps): JSX.Element {
  const puzzle = createMemo(() => readPuzzle(props.definition));
  return (
    <Show
      when={(() => {
        const read = puzzle();
        return read.valid ? read.value : null;
      })()}
      fallback={
        <Alert
          severity="error"
          dataSet={{ testid: 'word-tiles-puzzle-preview-unreadable' }}
        >
          {t`This puzzle cannot be shown.`}
        </Alert>
      }
    >
      {(read) => <PreviewBoard puzzle={read()} />}
    </Show>
  );
}

function rackText(rack: string): string {
  return rack
    .split('')
    .map((letter) => (letter === '?' ? t`blank` : letter))
    .join(' ');
}

function PreviewBoard(props: { puzzle: WordTilesPuzzle }): JSX.Element {
  const empty = newCandidate('', null);
  const cells = createMemo(() =>
    boardCells(framePosition(props.puzzle), empty, false)
  );
  return (
    <Section purpose="play">
      <WordPosition
        task="review"
        testId="word-tiles-puzzle-preview"
        cells={cells()}
      />
      <Narrative purpose="body">
        {props.puzzle.nextRacks
          ? t`Three racks: ${[props.puzzle.rack, ...props.puzzle.nextRacks].map(rackText).join(' · ')}. Target: ${props.puzzle.target} points.`
          : t`Rack: ${rackText(props.puzzle.rack)}. Target: ${props.puzzle.target} points.`}
      </Narrative>
    </Section>
  );
}
