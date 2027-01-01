import { t } from '@lingui/core/macro';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { WordProspect } from '@product/game-board-ui-client/letters';
import { WORD_TILES_SEATS } from '@product/word-tiles-shared/word-tiles-ruleset';

import type { JSX } from '@solidjs/web';
import type { WordTilesPreview } from './word-tiles-preview';

export function playerName(
  seats: GameBoardProps['seats'],
  seat: number
): string {
  const side = WORD_TILES_SEATS[seat];
  const name = seats?.find((entry) => entry.side === side)?.name?.trim();
  return name === undefined || name === '' ? seatName(seat) : name;
}

export function seatName(seat: number): string {
  const side = WORD_TILES_SEATS[seat];
  return side === 'white'
    ? t`Amber`
    : side === 'black'
      ? t`Teal`
      : side === 'red'
        ? t`Violet`
        : t`Coral`;
}

/**
 * What the candidate would score, or why it cannot be played, on one short
 * status line that is there before the first tile: placing tiles or playing
 * the word never moves the board or the rack. Puzzles show the first step
 * on this line. A live match announces it to screen readers.
 */
export function WordTilesPreviewPanel(props: {
  preview: WordTilesPreview;
  testId: string;
  showPrompt?: boolean;
}): JSX.Element {
  return (
    <WordProspect
      state={
        !props.showPrompt &&
        props.preview.kind === 'none' &&
        props.preview.prompt === true
          ? 'prompt'
          : props.preview.kind === 'score' && props.preview.playable
            ? 'playable'
            : 'pending'
      }
      testId={props.testId}
      message={props.preview.message}
    />
  );
}
