import type {
  BoardShape,
  ShapeBrush,
} from '@product/chess-board-core-shared/board-shapes';
import { chessBoardLayerTestId } from '@product/chess-board-core-shared/probe';
import type {
  BoardArrow,
  BoardOrientation,
  BoardTheme,
  Square,
} from '@product/chess-board-core-shared/types';
import {
  BOARD_VIEW_BOX,
  CELL_UNITS,
  squareOrigin,
} from '@product/chess-board-shared/board-units';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, For, Show } from 'solid-js';
import styles from '../chess-board/chess-board.module.css';
import {
  ChessBoardArrows,
  resolveArrowColor,
} from '../chess-board-arrows/index';
import type { ShapePreview } from '../chess-board-user-shapes';
import { PaintToken } from '../paint-token/index';
import { ChessAnnotations } from './annotations';

export type ChessBoardShapesProps = {
  readonly boardTestId: string;
  readonly orientation: Accessor<BoardOrientation>;
  readonly theme: Accessor<BoardTheme>;
  readonly start: Square | null;
  readonly shapes: Accessor<readonly BoardShape[]>;
  readonly arrows: Accessor<readonly BoardArrow[]>;
  readonly drawingEnabled: boolean;
  readonly onToggle: (from: Square, to: Square, brush: ShapeBrush) => void;
  readonly onClear: () => void;
  readonly preview: Accessor<ShapePreview | null>;
};

type Circle = Extract<BoardShape, { kind: 'circle' }>;

/**
 * Circle marks + the arrow layer for user / parent shapes.
 */
export function ChessBoardShapes(props: ChessBoardShapesProps): JSX.Element {
  const circles = createMemo(() => {
    const marks = props
      .shapes()
      .filter((s): s is Circle => s.kind === 'circle');
    if (props.start && !props.preview())
      marks.push({ kind: 'circle', square: props.start, color: 'primary' });
    return marks;
  });
  return (
    <ChessAnnotations
      aria-label="Personal chessboard annotations"
      value={props.shapes()}
      disabled={!props.drawingEnabled}
      onToggle={props.onToggle}
      onClear={props.onClear}
    >
      <Show when={circles().length > 0}>
        <svg
          class={`${styles['layer']} ${styles['svgLayer']} ${styles['shapes']}`}
          viewBox={BOARD_VIEW_BOX}
          aria-hidden="true"
          data-testid={chessBoardLayerTestId(props.boardTestId, 'shapes')}
        >
          <For each={circles()}>
            {(c) => {
              const origin = () => squareOrigin(c.square, props.orientation());
              return (
                <circle
                  cx={origin().x + CELL_UNITS / 2}
                  cy={origin().y + CELL_UNITS / 2}
                  r={CELL_UNITS * 0.46}
                  fill="none"
                  stroke={resolveArrowColor(props.theme(), c.color)}
                  stroke-width={CELL_UNITS * 0.07}
                  opacity={0.85}
                >
                  <PaintToken kind="circle" detail={c.color} at={c.square} />
                </circle>
              );
            }}
          </For>
        </svg>
      </Show>
      <ChessBoardArrows
        boardTestId={props.boardTestId}
        orientation={props.orientation}
        theme={props.theme}
        arrows={props.arrows}
        preview={props.preview}
      />
    </ChessAnnotations>
  );
}
