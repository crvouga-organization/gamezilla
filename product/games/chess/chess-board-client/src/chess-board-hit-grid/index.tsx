import { useLingui } from '@platform/lingui-solid-client/macro';
import { isSquare } from '@product/chess-board-core-shared/geometry';
import { chessBoardSquareTestId } from '@product/chess-board-core-shared/probe';
import type {
  BoardOrientation,
  CellFeedback,
  FileChar,
  Position,
  RankChar,
  Square,
} from '@product/chess-board-core-shared/types';
import { cellTransform } from '@product/chess-board-shared/board-units';
import {
  isArrowKey,
  moveCursor,
} from '@product/chess-board-shared/keyboard-nav';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, For } from 'solid-js';
import styles from '../chess-board/chess-board.module.css';
import { useChessSpeech } from '../chess-board/chess-speech';
import { ChessGrid } from './chess-grid';

const FILES: readonly FileChar[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS: readonly RankChar[] = ['8', '7', '6', '5', '4', '3', '2', '1'];

export type ChessBoardHitGridProps = {
  readonly boardTestId: string;
  readonly orientation: BoardOrientation;
  /** A square button took focus (tab, screen reader, roving focus). */
  readonly onSquareFocus: (square: Square) => void;
  readonly onSquareActivate: (square: Square) => void;
  readonly interactive: boolean;
  readonly browsing?: boolean;
  /** Position setup uses the square buttons directly, without a pointer session. */
  readonly direct?: boolean;
  readonly cursor: Square;
  readonly position: Accessor<Position>;
  readonly selected: Accessor<Square | null>;
  readonly legalTargets: Accessor<readonly Square[]>;
  readonly cellFeedback: Accessor<
    Partial<Record<Square, CellFeedback>> | undefined
  >;
};

function focusedSquare(target: EventTarget | null): Square | undefined {
  if (!(target instanceof HTMLElement)) return undefined;
  const square = target.dataset['square'];
  return square !== undefined && isSquare(square) ? square : undefined;
}

function pressed(props: ChessBoardHitGridProps, square: Square) {
  if (props.direct) return undefined;
  return props.selected() === square ? 'true' : 'false';
}

function setupKey(
  props: ChessBoardHitGridProps,
  square: Square,
  event: KeyboardEvent & { currentTarget: HTMLButtonElement }
) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (isArrowKey(event.key)) {
    event.preventDefault();
    const next = moveCursor(square, event.key, props.orientation);
    if (next)
      event.currentTarget
        .closest('[role=grid]')
        ?.querySelector<HTMLElement>(`[data-square="${next}"]`)
        ?.focus();
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    if (!event.repeat && props.interactive) props.onSquareActivate(square);
  }
}

function useSquareLabel(props: ChessBoardHitGridProps) {
  const { t } = useLingui();
  const speech = useChessSpeech();
  const targets = createMemo(() => new Set(props.legalTargets()));
  return (square: Square): string => {
    const name = speech.square(square, props.position());
    let base = name;
    if (props.browsing) {
      const left = square.charAt(0) < 'e' === (props.orientation === 'white');
      base = left ? t`${name}, Previous move` : t`${name}, Next move`;
    } else {
      const feedback = props.cellFeedback()?.[square]?.label;
      if (feedback !== undefined) base = t`${name}, ${feedback}`;
    }
    return targets().has(square) ? t`${base}, Legal destination` : base;
  };
}

/** Expose each chess square as a focusable button with its position and piece for screen readers. */
export function ChessBoardHitGrid(props: ChessBoardHitGridProps): JSX.Element {
  const { t } = useLingui();
  const ariaLabel = useSquareLabel(props);
  const disabled = () => !props.interactive;
  return (
    <ChessGrid
      aria-label={t`Chess board squares`}
      disabled={disabled()}
      onSquareActivate={(square) => props.onSquareActivate(square)}
      class={`box absolute inset-0 ${styles['grid']}`}
      onClick={(e) => {
        if (disabled() || (!props.direct && e.detail !== 0)) return;
        const square = focusedSquare(e.target);
        if (square !== undefined) props.onSquareActivate(square);
      }}
      onFocusIn={(e) => {
        const square = focusedSquare(e.target);
        if (square !== undefined) props.onSquareFocus(square);
      }}
    >
      <For each={RANKS}>
        {(rank) => (
          <div role="row">
            <For each={FILES}>
              {(file) => {
                const square: Square = `${file}${rank}`;
                return (
                  <div role="gridcell">
                    <button
                      type="button"
                      onKeyDown={
                        props.direct
                          ? (event) => setupKey(props, square, event)
                          : undefined
                      }
                      class={`${styles['cell']} ${styles['square']}`}
                      style={{
                        transform: cellTransform(square, props.orientation),
                      }}
                      data-testid={chessBoardSquareTestId(
                        props.boardTestId,
                        square
                      )}
                      data-square={square}
                      data-companion-cell={square}
                      aria-disabled={disabled() ? 'true' : 'false'}
                      aria-label={ariaLabel(square)}
                      aria-pressed={pressed(props, square)}
                      tabindex={props.cursor === square ? 0 : -1}
                    />
                  </div>
                );
              }}
            </For>
          </div>
        )}
      </For>
    </ChessGrid>
  );
}
