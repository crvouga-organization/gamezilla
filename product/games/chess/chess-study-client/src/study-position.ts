import {
  type FenFields,
  fenConsistencyError,
  parseFen,
  serializeFen,
} from '@product/chess-rules-shared/fen';
import {
  applyUci,
  type PositionStatus,
  positionStatus,
} from '@product/chess-rules-shared/moves';

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export type StudyMove = {
  readonly fen: string;
  readonly san: string;
  readonly uci: string;
  readonly isDraw?: boolean;
} & Partial<PositionStatus>;

export function play(position: string, action: string): StudyMove | null {
  const result = applyUci(position, action);
  return result.ok ? result : null;
}

export const FEN_LIMIT = 128;

function possibleMaterial(pieces: string) {
  const count = (piece: string) => pieces.split(piece).length - 1;
  const bishopColors = new Set(
    pieces
      .split('/')
      .flatMap((rank, row) =>
        Array.from(rank.matchAll(/b/g), (bishop) => (row + bishop.index) % 2)
      )
  );
  const promotions =
    Math.max(0, count('q') - 1) +
    Math.max(0, count('r') - 2) +
    (count('b') - bishopColors.size) +
    Math.max(0, count('n') - 2);
  return count('p') + promotions <= 8;
}

function validCounters(fields: FenFields) {
  return (
    Number.isSafeInteger(fields.fullmoveNumber) &&
    Number.isSafeInteger(fields.halfmoveClock) &&
    (fields.enPassant === '-' || fields.halfmoveClock === 0)
  );
}

function kingSafeBeforeDoublePush(fields: FenFields, expanded: string) {
  if (fields.enPassant === '-') return true;
  const ranks = expanded.split('/').map((row) => [...row]);
  const blackPushed = fields.sideToMove === 'w';
  const origin = ranks[blackPushed ? 1 : 6];
  const destination = ranks[blackPushed ? 3 : 4];
  if (!origin || !destination) return false;
  const file = fields.enPassant.charCodeAt(0) - 'a'.charCodeAt(0);
  origin[file] = blackPushed ? 'p' : 'P';
  destination[file] = '.';
  const placement = ranks
    .map((row) => row.join(''))
    .join('/')
    .replace(/\.+/g, (space) => String(space.length));
  const before = serializeFen({ ...fields, placement, enPassant: '-' });
  return positionStatus(before)?.isCheck === false;
}

export function canonicalPosition(fen: string) {
  if (fen.length > FEN_LIMIT) return null;
  const parsed = parseFen(fen);
  if (!parsed.ok || fenConsistencyError(parsed.fields)) return null;
  const fields = parsed.fields;
  const expanded = fields.placement.replace(/[1-8]/g, (n) =>
    '.'.repeat(Number(n))
  );
  if (
    !validCounters(fields) ||
    !possibleMaterial(expanded.replace(/[A-Z]/g, '.')) ||
    !possibleMaterial(expanded.replace(/[a-z]/g, '.').toLowerCase()) ||
    !kingSafeBeforeDoublePush(fields, expanded)
  )
    return null;
  const previousSide = serializeFen({
    ...fields,
    sideToMove: fields.sideToMove === 'w' ? 'b' : 'w',
    enPassant: '-',
  });
  if (positionStatus(previousSide)?.isCheck !== false) return null;
  return serializeFen(fields);
}
