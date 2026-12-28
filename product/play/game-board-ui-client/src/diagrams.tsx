import { assert } from '@platform/assert-shared/singleton';
import { usePreviewLabel } from '@platform/ui-client/preview-thumbnail';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { CellGridBoard, type CellGridCell } from './cell-grid-board';
import styles from './counting-track.module.css';

export { FleetDiagram, type FleetVessel } from './fleet-diagram';

type PuzzleBoardMarks = {
  readonly wrong: string | null;
  readonly hint: string | null;
  readonly solution: {
    readonly from: string | null;
    readonly to: string;
  } | null;
};
const PIECES: Readonly<
  Record<string, { glyph: string; name: string; side: 'one' | 'two' }>
> = {
  K: { glyph: '\u265A\uFE0E', name: 'white king', side: 'one' },
  Q: { glyph: '\u265B\uFE0E', name: 'white queen', side: 'one' },
  R: { glyph: '\u265C\uFE0E', name: 'white rook', side: 'one' },
  B: { glyph: '\u265D\uFE0E', name: 'white bishop', side: 'one' },
  N: { glyph: '\u265E\uFE0E', name: 'white knight', side: 'one' },
  P: { glyph: '\u265F\uFE0E', name: 'white pawn', side: 'one' },
  k: { glyph: '\u265A\uFE0E', name: 'black king', side: 'two' },
  q: { glyph: '\u265B\uFE0E', name: 'black queen', side: 'two' },
  r: { glyph: '\u265C\uFE0E', name: 'black rook', side: 'two' },
  b: { glyph: '\u265D\uFE0E', name: 'black bishop', side: 'two' },
  n: { glyph: '\u265E\uFE0E', name: 'black knight', side: 'two' },
  p: { glyph: '\u265F\uFE0E', name: 'black pawn', side: 'two' },
};
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

function rankSquares(rank: string): readonly string[] {
  return Array.from(rank).flatMap((symbol) =>
    /\d/.test(symbol) ? Array<string>(Number(symbol)).fill('') : [symbol]
  );
}

function isHinted(square: string, marks: PuzzleBoardMarks): boolean {
  return (
    marks.hint === square ||
    marks.solution?.from === square ||
    marks.solution?.to === square
  );
}

function cellLabel(
  square: string,
  pieceName: string,
  wrong: boolean,
  hinted: boolean
): string {
  const wrongNote = wrong ? ', wrong move' : '';
  const hintNote = hinted ? ', hint' : '';
  return `${square}, ${pieceName}${wrongNote}${hintNote}`;
}

function cellEmphasis(
  wrong: boolean,
  hinted: boolean
): CellGridCell['emphasis'] {
  if (wrong) return 'refused';
  return hinted ? 'pending' : 'none';
}

function cellOf(
  square: string,
  symbol: string,
  marks: PuzzleBoardMarks
): CellGridCell {
  const piece = PIECES[symbol];
  const wrong = marks.wrong === square;
  const hinted = isHinted(square, marks);
  return {
    id: square,
    glyph: piece?.glyph ?? '',
    label: cellLabel(square, piece?.name ?? 'empty', wrong, hinted),
    tone: wrong ? 'critical' : piece === undefined ? 'open' : 'occupied',
    emphasis: cellEmphasis(wrong, hinted),
    identity: piece?.side,
    enabled: false,
  };
}

function positionCells(
  position: string,
  marks: PuzzleBoardMarks
): readonly CellGridCell[] {
  const placement = (position.split(' ')[0] ?? '').split('/');
  return RANKS.flatMap((rank, row) => {
    const squares = rankSquares(placement[row] ?? '8');
    return FILES.map((file, column) =>
      cellOf(`${file}${rank}`, squares[column] ?? '', marks)
    );
  });
}

const NO_MARKS: PuzzleBoardMarks = { wrong: null, hint: null, solution: null };

type ChessDiagramProps = {
  readonly fen: string;
  readonly testId: string;
  readonly marks?: PuzzleBoardMarks | undefined;
};

/** Explain a chess position using the given pieces and annotations. */
export function ChessDiagram(props: ChessDiagramProps): JSX.Element {
  return (
    <CellGridBoard
      boardTheme="checkered"
      label="Puzzle position"
      testId={props.testId}
      columnLabels={FILES}
      rowLabels={RANKS}
      cells={positionCells(props.fen, props.marks ?? NO_MARKS)}
    />
  );
}

const MAX_COUNTING_STEPS = 256;

/** Represent the count required to reach a positive target. */
export function CountingTrack(props: {
  target: number;
  current?: number;
  testId: string;
}): JSX.Element {
  const steps = () => {
    const count = props.target + 1;
    assert.nonNegativeInteger(
      count,
      'counting track length must be a non-negative integer'
    );
    assert.inRange(
      count,
      0,
      MAX_COUNTING_STEPS,
      'counting track length exceeds bound'
    );
    return Array.from({ length: count }, (_, step) => step);
  };
  const current = () => props.current ?? 0;
  usePreviewLabel(() => `Count to ${props.target} from ${current()}`);
  return (
    <div
      class={styles['track']}
      role="img"
      aria-label={`Count from 0 to ${props.target}`}
      data-testid={props.testId}
    >
      <For each={steps()}>
        {(step) => (
          <span
            class={styles['step']}
            data-current={String(step === current())}
            data-piece={step === current() ? 'counter' : undefined}
          >
            <Show when={step === current()}>{step}</Show>
          </span>
        )}
      </For>
    </div>
  );
}
