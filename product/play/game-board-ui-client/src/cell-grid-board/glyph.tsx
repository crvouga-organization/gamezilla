import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import styles from './cell-grid-board.module.css';
import battleship from './cell-grid-board-battleship.module.css';
import quoridor from './cell-grid-board-quoridor.module.css';
import type { CellGridCell } from './index';

type Mark = string | (() => JSX.Element);
const blank = (): JSX.Element => null;

function mark(cell: CellGridCell | undefined): Mark {
  if (cell?.art) return cell.art;
  if (cell === undefined || cell.glyph.length === 0) return blank;
  return cell.glyph;
}

function draw(symbol: Mark): JSX.Element {
  return typeof symbol === 'function' ? symbol() : symbol;
}

/** Replaces the piece while keeping focus and pointer capture on the square. */
export function CellGlyph(props: {
  cell: CellGridCell | undefined;
}): JSX.Element {
  return (
    <Show when={mark(props.cell)} keyed>
      {(symbol) => (
        <span
          class={`${styles['glyph']} ${battleship['glyph']} ${quoridor['glyph']}`}
          aria-hidden="true"
        >
          {draw(symbol)}
        </span>
      )}
    </Show>
  );
}
