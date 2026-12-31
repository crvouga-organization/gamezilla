import { Chess, type Move as ChessJsMove } from 'chess.js';
import { castlingFromRookInput, isCastle } from './castling';
import { parseFen } from './fen';
import { isPromotion, parseUci, type UciMove } from './uci';

export type LegalMove = UciMove & {
  readonly uci: string;
  readonly san: string;
  readonly isCapture: boolean;
  readonly isCastle: boolean;
  readonly isEnPassant: boolean;
};

export type PositionStatus = {
  readonly isCheck: boolean;
  readonly isCheckmate: boolean;
  readonly isStalemate: boolean;
};

export type ApplyResult =
  | ({
      readonly ok: true;
      readonly isDraw: boolean;
      readonly fen: string;
      readonly uci: string;
      readonly san: string;
    } & PositionStatus)
  | {
      readonly ok: false;
      readonly reason: 'invalidFen' | 'malformedUci' | 'illegal';
    };

function toLegalMove(m: ChessJsMove): LegalMove {
  const promotion = isPromotion(m.promotion) ? m.promotion : undefined;
  const base = { from: m.from, to: m.to, uci: m.lan, san: m.san };
  return {
    ...base,
    ...(promotion !== undefined ? { promotion } : {}),
    isCapture: m.isCapture(),
    isCastle: isCastle(m),
    isEnPassant: m.isEnPassant(),
  };
}

export function legalMovesOf(chess: Chess): readonly LegalMove[] {
  return chess.moves({ verbose: true }).map(toLegalMove);
}

export function loadChess(fen: string): Chess | null {
  if (!parseFen(fen).ok) return null;
  return new Chess(fen);
}

export function legalMoves(fen: string): readonly LegalMove[] {
  const chess = loadChess(fen);
  return chess === null ? [] : legalMovesOf(chess);
}

function positionStatusOf(chess: Chess): PositionStatus {
  return {
    isCheck: chess.inCheck(),
    isCheckmate: chess.isCheckmate(),
    isStalemate: chess.isStalemate(),
  };
}

function tryMove(chess: Chess, move: UciMove): ChessJsMove | null {
  let played: ChessJsMove;
  try {
    played = chess.move(move);
  } catch {
    return null;
  }
  if (move.promotion !== undefined && played.promotion === undefined) {
    chess.undo();
    return null;
  }
  return played;
}

function playParsed(chess: Chess, move: UciMove): ChessJsMove | null {
  const direct = tryMove(chess, move);
  if (direct !== null) return direct;
  const alias = castlingFromRookInput(chess, move);
  return alias === null ? null : tryMove(chess, alias);
}

export function playUci(chess: Chess, uci: string): string | null {
  const parsed = parseUci(uci);
  if (parsed === null) return null;
  return playParsed(chess, parsed)?.san ?? null;
}

export function applyUci(fen: string, uci: string): ApplyResult {
  const chess = loadChess(fen);
  if (chess === null) return { ok: false, reason: 'invalidFen' };
  const parsed = parseUci(uci);
  if (parsed === null) return { ok: false, reason: 'malformedUci' };
  const played = playParsed(chess, parsed);
  if (played === null) return { ok: false, reason: 'illegal' };
  const status = positionStatusOf(chess);
  return {
    ok: true,
    isDraw:
      status.isStalemate ||
      chess.isDrawByFiftyMoves() ||
      chess.isInsufficientMaterial(),
    fen: chess.fen(),
    uci: played.lan,
    san: played.san,
    ...status,
  };
}

export function positionStatus(fen: string): PositionStatus | null {
  const chess = loadChess(fen);
  return chess === null ? null : positionStatusOf(chess);
}

export function isDrawnPosition(fen: string): boolean {
  return loadChess(fen)?.isDraw() ?? false;
}

export function hasMateInOne(fen: string): boolean {
  const chess = loadChess(fen);
  return chess !== null && chess.moves().some((san) => san.endsWith('#'));
}

const PERFT_STEP_LIMIT = Number.MAX_SAFE_INTEGER;

type PerftLevel = Iterator<LegalMove>;

function playPerftMove(chess: Chess, m: LegalMove): void {
  chess.move(m.promotion === undefined ? { from: m.from, to: m.to } : m);
}

function perftOf(chess: Chess, depth: number): number {
  if (depth === 1) return chess.moves().length;
  const levels: PerftLevel[] = [legalMovesOf(chess)[Symbol.iterator]()];
  let nodes = 0;
  for (let step = 0; step < PERFT_STEP_LIMIT; step++) {
    const level = levels[levels.length - 1];
    if (level === undefined) return nodes;
    const next = level.next();
    if (next.done) {
      levels.pop();
      if (levels.length > 0) chess.undo();
      continue;
    }
    playPerftMove(chess, next.value);
    if (depth - levels.length === 1) {
      nodes += chess.moves().length;
      chess.undo();
    } else {
      levels.push(legalMovesOf(chess)[Symbol.iterator]());
    }
  }
  throw new RangeError(
    `perft: walk exceeded ${PERFT_STEP_LIMIT} steps; the count is not exact`
  );
}

export function perft(fen: string, depth: number): number {
  const chess = loadChess(fen);
  if (chess === null) throw new Error(`perft: invalid FEN '${fen}'`);
  if (!Number.isInteger(depth) || depth < 0) {
    throw new Error(
      `perft: depth must be a non-negative integer, got ${depth}`
    );
  }
  return depth === 0 ? 1 : perftOf(chess, depth);
}
