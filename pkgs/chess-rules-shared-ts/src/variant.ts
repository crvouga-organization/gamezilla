import { Chess, type Color } from 'chess.js';
import { line960 } from './chess960';
import { playUci } from './moves';

export type Variant = 'Chess960' | 'King of the Hill' | 'Three-check';
type Winner = Color | 'draw' | null;
type Counts = Record<Color, number>;
const center = ['d4', 'e4', 'd5', 'e5'] as const;

function objective(board: Chess, mode: Variant, checks: Counts): Winner {
  if (mode === 'King of the Hill') {
    for (const square of center) {
      const piece = board.get(square);
      if (piece?.type === 'k') return piece.color;
    }
  } else {
    if (checks.w >= 3) return 'w';
    if (checks.b >= 3) return 'b';
  }
  return null;
}

function winner(board: Chess, mode: Variant, checks: Counts): Winner {
  const won = objective(board, mode, checks);
  if (won) return won;
  if (board.isCheckmate()) return board.turn() === 'w' ? 'b' : 'w';
  if (board.isStalemate() || board.isDrawByFiftyMoves()) return 'draw';
  if (
    mode === 'Three-check' &&
    !/[prnbq]/i.test(board.fen().split(' ')[0] ?? '')
  )
    return 'draw';
  return null;
}
function repetitionKey(board: Chess, checks: Counts, variant: Variant) {
  const key = board.fen().split(' ', 4).join(' ');
  return variant === 'Three-check'
    ? `${`${key + ' '}${checks.w}` + ' '}${checks.b}`
    : key;
}

export function variantLine(
  position: string,
  actions: readonly string[],
  variant: Variant
) {
  if (variant === 'Chess960') return line960(position, actions);
  const board = new Chess(position);
  const checks = { w: 0, b: 0 };
  const seen = new Map([[repetitionKey(board, checks, variant), 1]]);
  let result = winner(board, variant, checks);
  for (const action of actions) {
    const side = board.turn();
    if (result !== null || !playUci(board, action)) return null;
    if (board.inCheck()) checks[side]++;
    const key = repetitionKey(board, checks, variant);
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    result = winner(board, variant, checks) ?? (count >= 3 ? 'draw' : null);
  }
  return { variant, checks, result };
}
