import { assert } from '@platform/assert-shared/singleton';
import { board960, start960 } from './chess960';
import { type FenFields, fenConsistencyError, parseFen } from './fen';

/**
 * A Chess960 match position is Shredder-FEN, whose castling rights name the
 * rooks' files, followed by the number of the start it was played from:
 * `… w HAha - 0 1 960:518`. The number keeps the variant part of every position
 * of the game, including those where nobody can castle any more, and no
 * standard position has it.
 */
const START_TAG = /^960:(0|[1-9]\d{0,2})$/;
const STARTS = 960;
const FILES = 'abcdefgh';

/** The number of the start this position was played from, or null for a standard position. */
export function chess960Start(position: string): number | null {
  const tag = START_TAG.exec(position.split(' ')[6] ?? '');
  if (tag === null) return null;
  const start = Number(tag[1]);
  return start < STARTS ? start : null;
}

export function isChess960(position: string): boolean {
  return chess960Start(position) !== null;
}

export function chess960Initial(start: number): string {
  assert.inRange(start, 0, STARTS - 1, 'a Chess960 start is numbered 0 to 959');
  return withStart(start960(start), start);
}

export function withStart(fen: string, start: number): string {
  assert.inRange(start, 0, STARTS - 1, 'a Chess960 start is numbered 0 to 959');
  return `${fen} 960:${start}`;
}

/** The position in the notation other chess programs read, without the start's number. */
export function chess960Fen(position: string): string {
  return position.split(' ', 6).join(' ');
}

/**
 * The position as rules that only know standard castling can read it. A Chess960
 * position keeps everything but its castling rights, which they cannot express.
 */
export function standardFen(position: string): string {
  return isChess960(position) ? board960(chess960Fen(position)) : position;
}

function homes(start: number): { king: string; back: string; rights: string } {
  const [placement = '', , rights = ''] = start960(start).split(' ');
  const back = placement.slice(0, 8);
  return { king: FILES.charAt(back.indexOf('k')), back, rights };
}

function expanded(rank: string): string {
  return rank.replace(/\d/g, (gap) => '.'.repeat(Number(gap)));
}

/** Every right names a rook still on its home square beside a king that has never moved. */
function rightsHold(fields: FenFields, rights: string, start: number): boolean {
  if (rights === '-') return true;
  const home = homes(start);
  if (rights !== [...home.rights].filter((r) => rights.includes(r)).join(''))
    return false;
  const ranks = fields.placement.split('/');
  const king = FILES.indexOf(home.king);
  return [...rights].every((right) => {
    const white = right === right.toUpperCase();
    const rank = expanded(ranks[white ? 7 : 0] ?? '');
    const rook = FILES.indexOf(right.toLowerCase());
    return (
      rank.charAt(rook) === (white ? 'R' : 'r') &&
      rank.charAt(king) === (white ? 'K' : 'k')
    );
  });
}

/**
 * The fields of a well-formed Chess960 match position, castling rights aside, or
 * null. With White to move on move one, only the numbered start itself is one.
 */
export function parseChess960(position: string): FenFields | null {
  const start = chess960Start(position);
  if (start === null || position.split(' ').length !== 7) return null;
  const parsed = parseFen(standardFen(position));
  if (!parsed.ok || fenConsistencyError(parsed.fields) !== null) return null;
  const { sideToMove, fullmoveNumber } = parsed.fields;
  const unplayed = sideToMove === 'w' && fullmoveNumber === 1;
  if (unplayed && position !== chess960Initial(start)) return null;
  const rights = position.split(' ')[2] ?? '';
  return rightsHold(parsed.fields, rights, start) ? parsed.fields : null;
}
