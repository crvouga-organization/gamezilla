import {
  boardThemePreset,
  defaultBoardTheme,
  isBoardThemeId,
  isPieceSetId,
} from '@product/chess-board-shared/board-theme';
import type { JSX } from '@solidjs/web';
import { createMemo, For } from 'solid-js';
import { figureBackground } from '../chess-board-pieces/figures';
import styles from './chess-board.module.css';

const SAMPLE = [
  'br',
  'bn',
  'bb',
  'bq',
  'bk',
  'bp',
  'wr',
  'wn',
  'wb',
  'wq',
  'wk',
  'wp',
] as const;
const COLUMNS = 6;

/** Show both armies on the chosen squares. Unknown choices fall back to Maple and Carved. */
export function ChessAppearancePreview(props: {
  choices: { boardTheme: string; pieceSet: string };
}): JSX.Element {
  const theme = () =>
    isBoardThemeId(props.choices.boardTheme)
      ? props.choices.boardTheme
      : 'default';
  const pieces = () =>
    isPieceSetId(props.choices.pieceSet) ? props.choices.pieceSet : 'carved';
  const colors = createMemo(() => ({
    ...defaultBoardTheme(),
    ...boardThemePreset(theme()),
  }));
  return (
    <div
      class={styles['sample']}
      aria-hidden="true"
      data-testid="chess-look"
      data-look={`${theme()} ${pieces()}`}
    >
      <For each={SAMPLE}>
        {(piece, index) => (
          <div
            style={{
              'background-color':
                (index() + Math.floor(index() / COLUMNS)) % 2 === 0
                  ? colors().lightSquare
                  : colors().darkSquare,
              'background-image': figureBackground(piece, pieces()),
            }}
          />
        )}
      </For>
    </div>
  );
}
