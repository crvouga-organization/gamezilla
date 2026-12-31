import { Chess, type Color, type Square } from 'chess.js';
import { line960, start960 } from './chess960';
import {
  chess960Fen,
  chess960Start,
  isChess960,
  standardFen,
} from './chess960-position';

export function boardAt(fen: string): Chess {
  return new Chess(standardFen(fen));
}

export type Castle = {
  readonly uci: string;
  readonly san: string;
  readonly king: Square;
};

export function chess960Castles(fen: string): readonly Castle[] {
  if (!isChess960(fen)) return [];
  const [king] = boardAt(fen).findPiece({
    type: 'k',
    color: fen.split(' ')[1] === 'b' ? 'b' : 'w',
  });
  const castles = line960(chess960Fen(fen), [])?.castles ?? [];
  return king === undefined
    ? []
    : castles.map(({ uci, san }) => ({ uci, san, king }));
}

export function chess960Castle(fen: string, uci: string): Castle | undefined {
  return chess960Castles(fen).find((castle) => castle.uci === uci);
}

export function moveCount(fen: string): number {
  return boardAt(fen).moves().length + chess960Castles(fen).length;
}

export function drawnOnBoard(fen: string): boolean {
  const board = boardAt(fen);
  if (board.isInsufficientMaterial() || board.isDrawByFiftyMoves()) return true;
  return board.isStalemate() && chess960Castles(fen).length === 0;
}

export function mayCastle(fen: string, color: Color): boolean {
  const rights = fen.split(' ')[2] ?? '-';
  return (color === 'w' ? /[A-Z]/ : /[a-z]/).test(rights);
}

export type HomeFiles = Readonly<Record<'n' | 'b' | 'q', string>>;

const STANDARD_HOMES: HomeFiles = { n: 'bg', b: 'cf', q: 'd' };

export function homeFiles(fen: string): HomeFiles {
  const start = chess960Start(fen);
  if (start === null) return STANDARD_HOMES;
  const back = start960(start).slice(0, 8);
  const files = (piece: string) =>
    [...'abcdefgh'].filter((_, file) => back[file] === piece).join('');
  return { n: files('n'), b: files('b'), q: files('q') };
}
