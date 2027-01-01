import { assert } from '@platform/assert-shared/singleton';
import { ART_STYLE } from '@platform/ui-shared/artwork';
import { COLOR_PALETTES } from '@platform/ui-shared/color-palette';
import type { JSX } from '@solidjs/web';
export const FLEET_COLORS = {
  ink: 'var(--ui-color-game-battleship-ink)',
  steel: 'var(--ui-color-game-battleship-muted)',
  surface: 'var(--ui-color-game-battleship-surface)',
  sea: 'var(--ui-color-game-battleship-canvas)',
  water: 'var(--ui-color-game-battleship-water-top)',
  accent: 'var(--ui-color-game-battleship-accent)',
  hit: 'var(--ui-color-game-battleship-one)',
  ember: 'var(--ui-color-game-battleship-two)',
} as const;

export const FLAGSHIP = {
  hull: 'M12 26 44 13H288Q344 13 390 50Q344 87 288 87H44L12 74Z',
  deck: 'M30 34 54 25H284Q326 25 364 50Q326 75 284 75H54L30 66Z',
  bridge: 'M142 30H220L242 50 220 70H142L128 50Z',
} as const;

export type FleetPaint = {
  readonly hull: string;
  readonly deck: string;
  readonly stroke: string;
  readonly detail: string;
  readonly mark: string;
  readonly dash: string | undefined;
  readonly opacity: number;
};

export const AFLOAT_PAINT: FleetPaint = {
  hull: FLEET_COLORS.steel,
  deck: FLEET_COLORS.surface,
  stroke: FLEET_COLORS.ink,
  detail: FLEET_COLORS.sea,
  mark: FLEET_COLORS.ember,
  dash: undefined,
  opacity: 1,
};

/** Shared by the chart, ship picker and miniature. */
export function Flagship(props: { readonly paint: FleetPaint }): JSX.Element {
  return (
    <g opacity={props.paint.opacity}>
      <path
        d={FLAGSHIP.hull}
        fill={props.paint.hull}
        stroke={props.paint.stroke}
        stroke-width="5"
        stroke-linejoin="round"
        stroke-dasharray={props.paint.dash}
      />
      <path d={FLAGSHIP.deck} fill={props.paint.deck} />
      <path d={FLAGSHIP.bridge} fill={props.paint.hull} />
      <path
        d="M156 39h26v22h-26zM194 39h18l11 11-11 11h-18z"
        fill={props.paint.detail}
      />
      <path
        d="M48 26h12v48H48zM70 26h7v48h-7zM310 35l20 15-20 15z"
        fill={props.paint.mark}
      />
      <path
        d="M100 36a14 14 0 1 0 .01 0M270 36a14 14 0 1 0 .01 0"
        fill={props.paint.hull}
      />
    </g>
  );
}

export const figurePaper = COLOR_PALETTES.dark.boardCardFace;
export const figureInk = COLOR_PALETTES.dark.boardCardInk;
export const figureViewBox = '0 0 48 48';
export const figureStroke = ART_STYLE.weight;

export type Figure = { readonly body: string; readonly cuts: string };

export const crownedKing: Figure = {
  body: 'M21 4H27V9H32V14H27V19C36 11 45 20 39 28L34 34V37L37 40V42H11V40L14 37V34L9 28C3 20 12 11 21 19V14H16V9H21Z',
  cuts: 'M14 32Q24 29 34 32M15 37H33M24 20V26',
};

export const carvedKnight: Figure = {
  body: 'M10 42V38L13 35Q14 30 22 25L24 20L14 26L7 23L8 19L17 10L18 4L24 9L29 6L30 11Q39 16 36 35L38 39V42Z',
  cuts: 'M17 16L19 15M28 14Q35 20 33 31M14 36H34',
};

export const rackPaint = {
  surface: 'var(--ui-color-game-connect-four-surface)',
  hole: 'var(--ui-color-game-connect-four-hole)',
  red: 'var(--ui-color-game-connect-four-one)',
  gold: 'var(--ui-color-game-connect-four-two)',
  circle: 'var(--ui-color-game-connect-four-on-one)',
  diamond: 'var(--ui-color-game-connect-four-on-two)',
};

/** A 40-unit stamp shared by the live rack and the miniature. */
export function DiscStamp(props: { side: number }): JSX.Element {
  return (
    <g fill={props.side === 1 ? rackPaint.circle : rackPaint.diamond}>
      <circle
        cx="20"
        cy="20"
        r="15"
        fill="none"
        stroke={props.side === 1 ? rackPaint.circle : rackPaint.diamond}
        stroke-opacity=".38"
        stroke-width="1.5"
      />
      <path
        d={
          props.side === 1
            ? 'M13 20a7 7 0 1 0 14 0a7 7 0 1 0-14 0'
            : 'M20 10 30 20 20 30 10 20Z'
        }
      />
    </g>
  );
}

export const deck = {
  rail: 'var(--ui-color-game-hearts-canvas)',
  felt: 'var(--ui-color-game-hearts-surface)',
  trim: 'var(--ui-color-game-hearts-accent)',
  paper: 'var(--ui-color-board-card-face)',
  black: 'var(--ui-color-board-card-ink)',
  red: 'var(--ui-color-board-card-ink-red)',
} as const;

export const suits = {
  hearts: {
    symbol: '♥',
    ink: deck.red,
    path: 'M12 22C9 19 1 14 1 8A6 6 0 0 1 12 5A6 6 0 0 1 23 8C23 14 15 19 12 22Z',
  },
  spades: {
    symbol: '♠',
    ink: deck.black,
    path: 'M12 1C9 5 1 9 1 14A5.5 5.5 0 0 0 11 17Q11 20 7 23H17Q13 20 13 17A5.5 5.5 0 0 0 23 14C23 9 15 5 12 1Z',
  },
  clubs: {
    symbol: '♣',
    ink: deck.black,
    path: 'M8 10A5.5 5.5 0 1 1 16 10A5.5 5.5 0 1 1 13 17Q13 20 17 23H7Q11 20 11 17A5.5 5.5 0 1 1 8 10Z',
  },
  diamonds: {
    symbol: '♦',
    ink: deck.red,
    path: 'M12 0L22 12L12 24L2 12Z',
  },
} as const;
export type PlayingSuit = keyof typeof suits;

export const PATH_ART = {
  canvas: 'var(--ui-color-game-numberlink-canvas)',
  grid: 'var(--ui-color-game-numberlink-surface)',
  diameter: 74,
  width: 32,
  stitches: ['1 26', '16 16', '1 12 1 25', '24 14 1 14', 'none', '36 18'],
} as const;

export type PathTone =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple';

export function pathColor(tone: PathTone): string {
  return `var(--ui-color-path-${tone})`;
}

export function pathX(cell: number, columns: number): number {
  assert.positiveInteger(columns, 'path columns must be a positive integer');
  return ((cell % columns) + 0.5) * 100;
}

export function pathY(cell: number, columns: number): number {
  assert.positiveInteger(columns, 'path columns must be a positive integer');
  return (Math.floor(cell / columns) + 0.5) * 100;
}

export function pathPoints(cells: readonly number[], columns: number): string {
  return cells
    .map((cell) => `${pathX(cell, columns)},${pathY(cell, columns)}`)
    .join(' ');
}
