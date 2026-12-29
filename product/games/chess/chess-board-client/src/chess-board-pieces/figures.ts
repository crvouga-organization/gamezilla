import type {
  PieceCode,
  PieceType,
} from '@product/chess-board-core-shared/types';
import {
  type PieceSetColors,
  type PieceSetId,
  pieceSetColors,
} from '@product/chess-board-shared/board-theme';
import {
  carvedKnight,
  crownedKing,
  type Figure,
  figureInk,
  figurePaper,
  figureStroke,
  figureViewBox,
} from '@product/game-ui-client/game-tile/board-art';

const CARVED_FIGURES: Record<PieceType, Figure> = {
  k: crownedKing,
  n: carvedKnight,
  p: {
    body: 'M19 25A8.5 8.5 0 1 1 29 25L30 28H28Q28 33 35 37V42H13V37Q20 33 20 28H18Z',
    cuts: 'M20 27H28M16 37H32',
  },
  r: {
    body: 'M9 8H16V14H21V8H27V14H32V8H39V20L33 24V34L37 38V42H11V38L15 34V24L9 20Z',
    cuts: 'M12 20H36M16 25H32M15 35H33',
  },
  b: {
    body: 'M24 5Q30 10 33 15L24 24L35 18Q41 27 30 31L32 35L38 38V42H10V38L16 35L18 31C6 26 13 15 24 5Z',
    cuts: 'M18 31H30M16 36H32',
  },
  q: {
    body: 'M7 14L16 22L14 10L21 18L24 5L27 18L34 10L32 22L41 14L34 32V36L38 39V42H10V39L14 36V32Z',
    cuts: 'M14 30Q24 27 34 30M15 35H33',
  },
};

const NEO_FIGURES: Record<PieceType, Figure> = {
  p: {
    body: 'M24 12A6.5 6.5 0 1 1 23.99 12ZM19 24H29L33 37H37V42H11V37H15Z',
    cuts: 'M15 37H33',
  },
  r: {
    body: 'M11 10H17V15H21V10H27V15H31V10H37V20H33V35H37V42H11V35H15V20H11Z',
    cuts: 'M15 20H33M15 35H33',
  },
  n: {
    body: 'M14 42V36L18 28L12 24L15 16L22 9L28 11L35 19L33 27L28 29L34 36V42Z',
    cuts: 'M21 16H23M16 36H34',
  },
  b: {
    body: 'M24 7C31 12 35 20 32 29L36 37V42H12V37L16 29C13 20 17 12 24 7Z',
    cuts: 'M24 14V24M19 19H29M16 37H32',
  },
  q: {
    body: 'M9 15L17 24L16 11L24 21L32 11L31 24L39 15L35 35H38V42H10V35H13Z',
    cuts: 'M13 35H35',
  },
  k: {
    body: 'M22 6H26V11H30V15H26V19C34 19 39 24 37 33L35 37H38V42H10V37H13L11 33C9 24 14 19 22 19V15H18V11H22Z',
    cuts: 'M14 37H34M24 20V33',
  },
};

type PiecePalette = PieceSetColors & {
  readonly figures: Record<PieceType, Figure>;
};

const PIECE_PALETTES: Readonly<Record<PieceSetId, PiecePalette>> = {
  carved: {
    whiteFill: figurePaper,
    whiteStroke: figureInk,
    blackFill: figureInk,
    blackStroke: figurePaper,
    strokeWidth: figureStroke,
    figures: CARVED_FIGURES,
  },
  neo: { ...pieceSetColors('neo'), figures: NEO_FIGURES },
  classic: { ...pieceSetColors('classic'), figures: CARVED_FIGURES },
  'high-contrast': { ...pieceSetColors('high-contrast'), figures: NEO_FIGURES },
};

function sprite(
  palette: PiecePalette,
  kind: PieceType,
  white: boolean
): string {
  const shape = palette.figures[kind];
  const fill = white ? palette.whiteFill : palette.blackFill;
  const edge = white ? palette.whiteStroke : palette.blackStroke;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${figureViewBox}" stroke="${edge}" stroke-width="${String(palette.strokeWidth)}" stroke-linejoin="round" stroke-linecap="round"><path fill="${fill}" d="${shape.body}"/><path fill="none" d="${shape.cuts}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function buildSet(palette: PiecePalette): Record<PieceCode, string> {
  return {
    wp: sprite(palette, 'p', true),
    wn: sprite(palette, 'n', true),
    wb: sprite(palette, 'b', true),
    wr: sprite(palette, 'r', true),
    wq: sprite(palette, 'q', true),
    wk: sprite(palette, 'k', true),
    bp: sprite(palette, 'p', false),
    bn: sprite(palette, 'n', false),
    bb: sprite(palette, 'b', false),
    br: sprite(palette, 'r', false),
    bq: sprite(palette, 'q', false),
    bk: sprite(palette, 'k', false),
  };
}

const BACKGROUNDS_BY_SET: Readonly<
  Record<PieceSetId, Record<PieceCode, string>>
> = {
  carved: buildSet(PIECE_PALETTES.carved),
  neo: buildSet(PIECE_PALETTES.neo),
  classic: buildSet(PIECE_PALETTES.classic),
  'high-contrast': buildSet(PIECE_PALETTES['high-contrast']),
};

export function figureBackground(
  code: PieceCode,
  pieceSet: PieceSetId = 'carved'
): string {
  return BACKGROUNDS_BY_SET[pieceSet][code];
}

const readyFigures = new Map<PieceSetId, readonly HTMLImageElement[]>();

export function prepareFigures(
  pieceSet: PieceSetId = 'carved'
): readonly HTMLImageElement[] {
  const ready = readyFigures.get(pieceSet);
  if (ready !== undefined || typeof Image === 'undefined') return ready ?? [];
  const pictures = Object.values(BACKGROUNDS_BY_SET[pieceSet]).map((url) => {
    const picture = new Image();
    picture.src = url.slice('url("'.length, -'")'.length);
    return picture;
  });
  readyFigures.set(pieceSet, pictures);
  return pictures;
}
