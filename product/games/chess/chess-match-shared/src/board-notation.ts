import {
  encodeMove,
  MOVE_FLAG,
  moveFlag,
  moveFrom,
  movePromotion,
  moveTo,
  squareName,
} from '@product/chess-companion-shared/engine-move-code';
import {
  hasLegalMove,
  isCapture,
  isLegal,
} from '@product/chess-companion-shared/engine-moves';
import { at, PAWN } from '@product/chess-companion-shared/engine-piece';
import type { EnginePosition } from '@product/chess-companion-shared/engine-position';

const WHITE_LETTERS = ' PNBRQK';
const BLACK_LETTERS = ' pnbrqk';
const CASTLING_LETTERS = 'KQkq';

function pieceLetter(piece: number): string {
  return piece > 0 ? WHITE_LETTERS.charAt(piece) : BLACK_LETTERS.charAt(-piece);
}

function rankText(position: EnginePosition, rank: number): string {
  let text = '';
  let gap = 0;
  for (let square = rank << 4; square < (rank << 4) + 8; square++) {
    const piece = at(position.squares, square);
    if (piece === 0) {
      gap++;
      continue;
    }
    text += gap === 0 ? pieceLetter(piece) : `${gap}${pieceLetter(piece)}`;
    gap = 0;
  }
  return gap === 0 ? text : `${text}${gap}`;
}

/** Chess960 rights name each rook's file, since the rook can start on any. */
function castlingLetter(position: EnginePosition, right: number): string {
  if (!position.chess960) return CASTLING_LETTERS.charAt(right);
  const file = squareName(at(position.castleRooks, right)).charAt(0);
  return right < 2 ? file.toUpperCase() : file;
}

function castlingText(position: EnginePosition): string {
  let text = '';
  for (let right = 0; right < CASTLING_LETTERS.length; right++)
    if ((position.castling & (1 << right)) !== 0)
      text += castlingLetter(position, right);
  return text === '' ? '-' : text;
}

function enPassantText(position: EnginePosition): string {
  const target = position.enPassant;
  if (target < 0) return '-';
  const beside = target - 16 * position.side;
  const playable = [beside - 1, beside + 1].some(
    (from) =>
      (from & 0x88) === 0 &&
      at(position.squares, from) === PAWN * position.side &&
      isLegal(position, encodeMove(from, target, 0, MOVE_FLAG.enPassant))
  );
  return playable ? squareName(target) : '-';
}

export function positionText(position: EnginePosition): string {
  let board = rankText(position, 7);
  for (let rank = 6; rank >= 0; rank--) board += `/${rankText(position, rank)}`;
  const side = position.side === 1 ? 'w' : 'b';
  return `${board} ${side} ${castlingText(position)} ${enPassantText(position)}`;
}

function originHint(move: number, alternatives: readonly number[]): string {
  const from = moveFrom(move);
  const rivals = alternatives
    .filter((other) => moveTo(other) === moveTo(move))
    .map(moveFrom)
    .filter((other) => other !== from);
  if (rivals.length === 0) return '';
  const name = squareName(from);
  if (!rivals.some((other) => (other & 7) === (from & 7)))
    return name.charAt(0);
  return rivals.some((other) => other >> 4 === from >> 4)
    ? name
    : name.charAt(1);
}

export function moveNotation(
  position: EnginePosition,
  move: number,
  alternatives: readonly number[]
): string {
  const from = moveFrom(move);
  const to = moveTo(move);
  if (moveFlag(move) === MOVE_FLAG.castle) return to > from ? 'O-O' : 'O-O-O';
  const captures = isCapture(position, move);
  const kind = Math.abs(at(position.squares, from));
  const pawnFile = captures ? squareName(from).charAt(0) : '';
  const mover =
    kind === PAWN
      ? pawnFile
      : `${WHITE_LETTERS.charAt(kind)}${originHint(move, alternatives)}`;
  const promotion = movePromotion(move);
  return `${mover}${captures ? 'x' : ''}${squareName(to)}${
    promotion === 0 ? '' : `=${WHITE_LETTERS.charAt(promotion)}`
  }`;
}

export function checkMark(position: EnginePosition): '' | '+' | '#' {
  if (!position.inCheck()) return '';
  return hasLegalMove(position) ? '+' : '#';
}
