import type { Square } from '@product/chess-board-core-shared/types';

const CASTLE =
  'r3k2r/pppqbppp/2n1bn2/3pp3/3PP3/2N1BN2/PPPQBPPP/R3K2R w KQkq - 0 1';
export const SPECIAL_FRAMES: readonly {
  readonly name: string;
  readonly fen: string;
  readonly from: Square;
  readonly to: Square;
  readonly promotion?: 'q';
}[] = [
  {
    name: 'knight',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    from: 'g1',
    to: 'f3',
  },
  { name: 'kingside castle', fen: CASTLE, from: 'e1', to: 'g1' },
  { name: 'queenside castle', fen: CASTLE, from: 'e1', to: 'c1' },
  {
    name: 'en passant',
    fen: 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3',
    from: 'e5',
    to: 'f6',
  },
  {
    name: 'capture promotion',
    fen: '1n5k/P7/8/8/8/8/8/6K1 w - - 0 1',
    from: 'a7',
    to: 'b8',
    promotion: 'q',
  },
  {
    name: 'promotion',
    fen: '1n5k/P7/8/8/8/8/8/6K1 w - - 0 1',
    from: 'a7',
    to: 'a8',
    promotion: 'q',
  },
];

export type Point = { readonly x: number; readonly y: number };
export type MovingFrame = {
  readonly piece: Point;
  readonly source: Point;
  readonly destination: Point;
};
export type SpecialFrame = {
  readonly moving: readonly MovingFrame[];
  readonly pieces: readonly string[];
  readonly ghosts: readonly {
    readonly code: string;
    readonly opacity: number;
    readonly square: string;
    readonly center: Point;
  }[];
  readonly squares: Readonly<Record<string, Point>>;
};

const SCRIPT_BREAKOUT = /[<>/\u2028\u2029]/g;

export function embedScriptValue(value: unknown): string {
  const json = JSON.stringify(value);
  if (typeof json !== 'string') {
    throw new TypeError('Cannot embed a value that JSON.stringify omits');
  }
  return json.replace(SCRIPT_BREAKOUT, (char) => {
    const code = char.charCodeAt(0).toString(16).padStart(4, '0');
    return `\\u${code}`;
  });
}

export function specialFrameStartScript(options: {
  readonly fen: string;
  readonly size: number;
  readonly orientation: 'white' | 'black';
  readonly from: Square;
  readonly to: Square;
  readonly promotion?: 'q' | undefined;
}): string {
  const reset = embedScriptValue({
    fen: options.fen,
    size: options.size,
    orientation: options.orientation,
    showCoordinates: false,
  });
  const move = embedScriptValue({ from: options.from, to: options.to });
  const promote =
    options.promotion === undefined
      ? ''
      : 'document.querySelector(\'[data-testid="browser-board-promotion-q"]\').click(); window.boardExample.freeze(0); ';
  return `(() => { const move = ${move}; window.boardExample.reset(${reset}); window.boardExample.move(move.from, move.to); ${promote}document.querySelector('[data-testid="browser-board"]').focus(); return window.boardExample.paint(); })()`;
}

export function specialFrameResetScript(options: {
  readonly fen: string;
  readonly size: number;
  readonly orientation?: 'white' | 'black';
  readonly showCoordinates?: boolean;
  readonly animations?: boolean;
}): string {
  return `(() => { window.boardExample.reset(${embedScriptValue(options)}); return window.boardExample.paint(); })()`;
}

export function specialFrameLowEndMoveScript(options: {
  readonly fen: string;
  readonly size: number;
  readonly from: Square;
  readonly to: Square;
  readonly freezeMs: number;
}): string {
  const args = embedScriptValue(options);
  return `(() => { const args = ${args}; window.boardExample.reset({ fen: args.fen, size: args.size }); window.boardExample.lowEndDevice(true); window.boardExample.move(args.from, args.to); window.boardExample.freeze(args.freezeMs); return window.boardExample.paint(); })()`;
}

export function specialFrameRead(
  moves: readonly { from: string; to: string }[]
) {
  return `(() => {
    const board = document.querySelector('[data-testid="browser-board"]');
    const center = el => { const r=el.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; };
    const squares = Object.fromEntries([...board.querySelectorAll('[data-square]')]
      .map(el=>[el.dataset.square,center(el)]));
    return {
      moving: ${embedScriptValue(moves)}.map(m=>({
        source:squares[m.from],destination:squares[m.to],
        piece:center(board.querySelector('[data-piece-square="'+m.to+'"]'))})),
      pieces:[...board.querySelectorAll('[data-piece-square]')]
        .map(el=>el.dataset.piece+'@'+el.dataset.pieceSquare).sort(),
      ghosts:[...board.querySelectorAll('[data-piece]:not([data-piece-square])')]
        .map(el=>({code:el.dataset.piece,opacity:Number(getComputedStyle(el).opacity),square:el.textContent,center:center(el)})),squares
    };
  })()`;
}
