import { assert } from '@platform/assert-shared/singleton';
import { usePreviewLabel } from '@platform/ui-client/preview-thumbnail';
import { useParticipant } from '@product/game-ui-client/participants';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import { BattleshipShipDock } from './battleship-ship-dock';
import type { BattleshipShipClass } from './battleship-ships';
import { BattleshipWholeBoard } from './battleship-target-layout';
import {
  CardTable,
  type CardTableCard,
  type CardTableSeat,
} from './card-table';
import { CellGridBoard, type CellGridCell } from './cell-grid-board';
import styles from './counting-track.module.css';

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

const FLEET_FILES = 'abcdefghij'.split('');
const COLUMNS = FLEET_FILES.map((file) => file.toUpperCase());
const ROWS = FLEET_FILES.map((_, index) => String(index + 1));
const CELLS = ROWS.flatMap((row) => FLEET_FILES.map((file) => file + row));

export type FleetVessel = {
  readonly ship: BattleshipShipClass;
  readonly name: string;
  readonly cells: readonly [string, ...string[]];
};

type Placing = {
  readonly ship: BattleshipShipClass;
  readonly name: string;
  readonly detail: string;
  readonly orientation: 'h' | 'v';
  readonly rotate: () => void;
  readonly available: (cell: string) => boolean;
  readonly place: (cell: string) => void;
};

function hull({ ship, cells }: FleetVessel) {
  const bow = cells[0];
  return {
    ship,
    bow,
    col: FLEET_FILES.indexOf(bow.charAt(0)),
    row: Number(bow.slice(1)) - 1,
    orientation: cells[1]?.charAt(0) === bow.charAt(0) ? 'v' : 'h',
    length: cells.length,
    state: 'afloat',
  } as const;
}

/** Show only the supplied vessels. With no active placement the chart is read-only. */
export function FleetDiagram(props: {
  readonly testId: string;
  readonly label: string;
  readonly ships: readonly FleetVessel[];
  readonly placing?: Placing | undefined;
}): JSX.Element {
  const cells = createMemo(() =>
    CELLS.map((id): CellGridCell => {
      const ship = props.ships.find((vessel) => vessel.cells.includes(id));
      return {
        id,
        glyph: '',
        tone: ship ? 'occupied' : 'open',
        label: `${id.toUpperCase()}: ${ship?.name ?? 'open water'}`,
        enabled: !ship && props.placing?.available(id) === true,
      };
    })
  );
  return (
    <div class={styles['diagram']} data-fleet-diagram="">
      <BattleshipWholeBoard scrolls>
        <CellGridBoard
          battleshipSurface="fleet"
          battleshipShips={props.ships.map(hull)}
          fill
          label={props.label}
          testId={`${props.testId}-grid`}
          cellTestId={(cell) => `${props.testId}-cell-${cell}`}
          columnLabels={COLUMNS}
          rowLabels={ROWS}
          cells={cells()}
          onActivate={props.placing?.place}
          cue="pick"
        />
      </BattleshipWholeBoard>
      <Show when={props.placing}>
        {(next) => (
          <BattleshipShipDock
            label="Ships"
            ships={[
              {
                id: next().ship,
                name: next().name,
                detail: next().detail,
                placed: false,
                testId: `${props.testId}-ship-${next().ship}`,
              },
            ]}
            value={next().ship}
            orientation={next().orientation}
            onChange={next().rotate}
            onRepeat={next().rotate}
          />
        )}
      </Show>
    </div>
  );
}

const TRICK_POSITIONS = {
  white: 'bottom',
  black: 'left',
  red: 'top',
  blue: 'right',
} as const;

type PlayedCard = {
  readonly side: keyof typeof TRICK_POSITIONS;
  readonly name: string;
  readonly card: CardTableCard;
  readonly won?: string | undefined;
};

/** Show the cards already played to a trick without offering a private hand. */
export function TrickDiagram(props: {
  readonly testId: string;
  readonly label: string;
  readonly summary: string;
  readonly plays: readonly PlayedCard[];
}): JSX.Element {
  const player = useParticipant();
  const seats = createMemo(() =>
    props.plays.map((play): CardTableSeat => {
      const participant = player?.(play.side);
      return {
        position: TRICK_POSITIONS[play.side],
        get name() {
          return participant?.name ?? play.name;
        },
        player: participant?.content,
        testId: `${props.testId}-seat-${play.side}`,
        facts: [],
        active: false,
        won: play.won,
        played: play.card,
      };
    })
  );
  return (
    <CardTable
      testId={props.testId}
      label={props.label}
      dataSet={{ 'public-trick': 'true' }}
      center={props.summary}
      centerSpokenOnly
      seats={seats()}
      trick
      hand={[]}
      handLabel={props.label}
      cardTestId={(id) => `${props.testId}-card-${id}`}
      onCard={() => {
        throw new Error('A public trick has no private hand.');
      }}
    />
  );
}
