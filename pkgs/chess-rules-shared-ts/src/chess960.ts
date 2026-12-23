import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { Chess, type Color, type Square } from 'chess.js';
import { parseFen } from './fen';
import { playUci } from './moves';
import { isSquare } from './squares';

const files = 'abcdefgh';
export function start960(seed: number): string {
  if (!Number.isInteger(seed) || seed < 0 || seed >= 960)
    throw new RangeError('Chess960 position');
  const rank = Array.from(files, () => '');
  rank[2 * (seed % 4) + 1] = 'B';
  rank[2 * (Math.floor(seed / 4) % 4)] = 'B';
  const fill = (n: number, piece: string) => {
    const index = rank.flatMap((p, i) => (p ? [] : [i]))[n];
    if (index === undefined) throw new Error('Invalid Chess960 rank');
    rank[index] = piece;
    return files.charAt(index);
  };
  fill(Math.floor(seed / 16) % 6, 'Q');
  const pair = ['01', '02', '03', '04', '12', '13', '14', '23', '24', '34'][
    Math.floor(seed / 96)
  ];
  if (!pair) throw new Error('Missing knights');
  fill(Number(pair[1]), 'N');
  fill(Number(pair[0]), 'N');
  const left = fill(0, 'R');
  fill(0, 'K');
  const rights = fill(0, 'R') + left;
  const white = rank.join('');
  return `${white.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${white} w ${rights.toUpperCase()}${rights} - 0 1`;
}

function withRights(fen: string, rights: string) {
  const fields = fen.split(' ');
  fields[2] = rights || '-';
  return fields.join(' ');
}

export function board960(fen: string) {
  return withRights(fen, '');
}

function square(file: number, color: Color): Square {
  const value = files.charAt(file) + (color === 'w' ? '1' : '8');
  if (!isSquare(value)) throw new RangeError('Invalid home square');
  return value;
}

function home(right: string) {
  return square(
    files.indexOf(right.toLowerCase()),
    right === right.toUpperCase() ? 'w' : 'b'
  );
}

function validRights(board: Chess, rights: string) {
  const wings = new Set<string>();
  for (const right of rights) {
    const rook = home(right);
    const color = rook.endsWith('1') ? 'w' : 'b';
    const king = board.findPiece({ color, type: 'k' })[0];
    const piece = board.get(rook);
    if (
      !king ||
      king[1] !== rook[1] ||
      piece?.type !== 'r' ||
      piece.color !== color
    )
      return false;
    wings.add(color + (rook > king ? 'K' : 'Q'));
  }
  return wings.size === rights.length;
}

function between(from: Square, to: Square, color: Color) {
  const a = files.indexOf(from.charAt(0)),
    b = files.indexOf(to.charAt(0));
  const span = Math.abs(a - b) + 1;
  assert.inRange(
    span,
    1,
    files.length,
    'chess960 castling path span must fit within board files'
  );
  return Array.from({ length: span }, (_, i) =>
    square(a + Math.sign(b - a) * i, color)
  );
}

type Castle = { uci: string; san: string; fen: string };
function castle(board: Chess, king: Square, rook: Square): Castle | null {
  const color = board.turn();
  const enemy = color === 'w' ? 'b' : 'w';
  const short = rook > king;
  const target = square(short ? 6 : 2, color);
  const end = square(short ? 5 : 3, color);
  const path = between(king, target, color);
  const empty = new Chess(board.fen());
  empty.remove(king);
  empty.remove(rook);
  if ([...path, ...between(rook, end, color)].some((s) => empty.get(s)))
    return null;
  if (path.some((s) => board.isAttacked(s, enemy))) return null;
  empty.put({ type: 'k', color }, target);
  empty.put({ type: 'r', color }, end);
  if (empty.isAttacked(target, enemy)) return null;
  const half = Number(board.fen().split(' ')[4]) + 1;
  const full = board.moveNumber() + Number(color === 'b');
  const fen = `${empty.fen().split(' ')[0]} ${enemy} - - ${half} ${full}`;
  const next = new Chess(fen);
  const suffix = next.isCheckmate() ? '#' : next.inCheck() ? '+' : '';
  return { fen, uci: king + rook, san: (short ? 'O-O' : 'O-O-O') + suffix };
}

function options(board: Chess, rights: string) {
  const king = board.findPiece({ type: 'k', color: board.turn() })[0];
  if (!king || board.inCheck()) return [];
  return Array.from(rights)
    .map(home)
    .filter((rook) => rook[1] === king[1])
    .flatMap((rook) => castle(board, king, rook) ?? []);
}

function remaining(board: Chess, rights: string, uci: string) {
  const from = uci.slice(0, 2);
  const king = isSquare(from) && board.get(from)?.type === 'k';
  return Array.from(rights)
    .filter((r) => {
      const rook = home(r);
      if (king && rook[1] === from[1]) return false;
      return rook !== from && rook !== uci.slice(2, 4);
    })
    .join('');
}

type State = { board: Chess; rights: string; castles: Castle[] };
function advance(state: State, action: string, sanInput: boolean) {
  const special = state.castles.find(
    (c) => (sanInput ? c.san : c.uci) === action
  );
  const before = state.board;
  const board = special ? new Chess(special.fen) : new Chess(before.fen());
  const san =
    special?.san ??
    (sanInput
      ? board.move(action, { strict: true }).san
      : playUci(board, action));
  if (!san) return null;
  const uci = special?.uci ?? board.history({ verbose: true })[0]?.lan;
  if (!uci || uci.slice(0, 2) === uci.slice(2, 4)) return null;
  state.rights = remaining(before, state.rights, uci);
  state.board = board;
  state.castles = options(board, state.rights);
  return { fen: board.fen(), san, uci, mate: board.isCheckmate() };
}

function status(
  state: State,
  seen: Map<string, number>
): Color | 'draw' | null {
  const board = state.board;
  if (board.isCheckmate()) return board.turn() === 'w' ? 'b' : 'w';
  const key = withRights(board.fen(), state.rights).split(' ', 4).join(' ');
  const n = (seen.get(key) ?? 0) + 1;
  seen.set(key, n);
  if (n >= 3 || board.isDrawByFiftyMoves() || board.isInsufficientMaterial())
    return 'draw';
  return !state.castles.length && board.isStalemate() ? 'draw' : null;
}

export function line960(
  position: string,
  actions: readonly string[],
  sanInput = false
) {
  const initial = board960(position);
  const field = position.split(' ')[2];
  if (!field || !/^(-|[A-Ha-h]{1,4})$/.test(field) || !parseFen(initial).ok)
    return null;
  const rights = field === '-' ? '' : field;
  const board = new Chess(initial);
  if (!validRights(board, rights)) return null;
  const state: State = { board, rights, castles: options(board, rights) };
  const seen = new Map<string, number>();
  const moves = [];
  let result = status(state, seen);
  for (const action of actions) {
    if (result) return null;
    const move = advance(state, action, sanInput);
    if (!move) return null;
    moves.push(move);
    result = status(state, seen);
  }
  return {
    variant: 'Chess960' as const,
    checks: { w: 0, b: 0 },
    result,
    moves,
    castles: result ? [] : state.castles,
    fen: withRights(state.board.fen(), state.rights),
  };
}
