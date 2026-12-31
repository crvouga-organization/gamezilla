import { assert } from '@platform/assert-shared/singleton';
import { board960, start960 } from './chess960';
import { type FenFields, parseFen } from './fen';

const START_TAG = /^960:(0|[1-9]\d{0,2})$/;
const STARTS = 960;
const FILES = 'abcdefgh';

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

export function chess960FromFen(fen: string): string | null {
  const placement = `${fen.split(' ')[0]} `;
  for (let start = 0; start < STARTS; start += 1) {
    const initial = start960(start);
    if (!initial.startsWith(placement)) continue;
    const { rights } = homes(start);
    return fen === initial || fen === initial.replace(rights, 'KQkq')
      ? withStart(initial, start)
      : null;
  }
  return null;
}

export function withStart(fen: string, start: number): string {
  assert.inRange(start, 0, STARTS - 1, 'a Chess960 start is numbered 0 to 959');
  return `${fen} 960:${start}`;
}

export function chess960Fen(position: string): string {
  return position.split(' ', 6).join(' ');
}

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

export function parseChess960(position: string): FenFields | null {
  const start = chess960Start(position);
  if (start === null || position.split(' ').length !== 7) return null;
  const parsed = parseFen(standardFen(position));
  if (!parsed.ok) return null;
  const { sideToMove, fullmoveNumber } = parsed.fields;
  const unplayed = sideToMove === 'w' && fullmoveNumber === 1;
  if (unplayed && position !== chess960Initial(start)) return null;
  const rights = position.split(' ')[2] ?? '';
  return rightsHold(parsed.fields, rights, start) ? parsed.fields : null;
}
