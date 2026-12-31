import { assert } from '@platform/assert-shared/singleton';
import { castlingFromRookInput } from '@product/chess-rules-shared/moves';
import { standardFen } from '@product/chess-rules-shared/chess960-position';
import { Chess, type Move as ChessJsMove } from 'chess.js';
import { moveFromChessJs } from './chess-js-move';
import {
  type Chess960Setup,
  castleMeant,
  castleMove,
  castlePremoves,
  castleTargets,
  chess960After,
  chess960Setup,
  positionWith,
  validPosition,
} from './chess960-setup';
import type { Destination } from './destinations';
import { allDestinationsFrom } from './destinations';
import {
  fileAt,
  fileOf,
  indexFromSquare,
  rankAt,
  rankOf,
  squareOf,
} from './geometry';
import { inferLastMoveFromPositionDiff } from './infer-move';
import { positionFromChess } from './position';
import type { Move, PieceColor, Position, Square } from './types';

export type MoveInput = {
  from: Square;
  to: Square;
  promotion?: Move['promotion'];
};

export type TryMoveOk = {
  ok: true;
  move: Move;
  inCheck: boolean;
  isCheckmate: boolean;
  isStalemate: boolean;
  isDraw: boolean;
  isGameOver: boolean;
};

export type TryMoveResult = TryMoveOk | { ok: false };

export type ApplyExternalFenResult = {
  moved: Move | null;
  inCheck: boolean;
  isCheckmate: boolean;
  isStalemate: boolean;
  isGameOver: boolean;
};

export type ChessGameSnapshot = {
  readonly fen: string;
  readonly turn: PieceColor;
  readonly position: Position;
  readonly lastMove: Move | null;
  readonly inCheck: boolean;
  readonly isCheckmate: boolean;
  readonly isStalemate: boolean;
  readonly isDraw: boolean;
  readonly isGameOver: boolean;
};

type Direction = readonly [number, number];

const KNIGHT_JUMPS: readonly Direction[] = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];

const DIAGONAL_DIRS: readonly Direction[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const ORTHOGONAL_DIRS: readonly Direction[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const QUEEN_DIRS: readonly Direction[] = [...DIAGONAL_DIRS, ...ORTHOGONAL_DIRS];

type PremoveOrigin = {
  readonly from: Square;
  readonly fileIndex: number;
  readonly rankIndex: number;
};

function pushSquare(
  targets: Square[],
  from: Square,
  fileIndex: number,
  rankIndex: number
): void {
  if (fileIndex < 0 || fileIndex > 7 || rankIndex < 0 || rankIndex > 7) return;
  const sq = squareOf(fileAt(fileIndex), rankAt(rankIndex));
  if (sq !== from && !targets.includes(sq)) targets.push(sq);
}

function pushRays(
  targets: Square[],
  origin: PremoveOrigin,
  dirs: readonly Direction[]
): void {
  for (const [df, dr] of dirs) {
    for (let step = 1; step < 8; step += 1) {
      const f = origin.fileIndex + df * step;
      const r = origin.rankIndex + dr * step;
      if (f < 0 || f > 7 || r < 0 || r > 7) break;
      pushSquare(targets, origin.from, f, r);
    }
  }
}

function pushPawnPremoves(
  targets: Square[],
  origin: PremoveOrigin,
  color: PieceColor
): void {
  const dir = color === 'w' ? 1 : -1;
  const startRank = color === 'w' ? 1 : 6;
  pushSquare(targets, origin.from, origin.fileIndex, origin.rankIndex + dir);
  if (origin.rankIndex === startRank)
    pushSquare(
      targets,
      origin.from,
      origin.fileIndex,
      origin.rankIndex + 2 * dir
    );
  pushSquare(
    targets,
    origin.from,
    origin.fileIndex - 1,
    origin.rankIndex + dir
  );
  pushSquare(
    targets,
    origin.from,
    origin.fileIndex + 1,
    origin.rankIndex + dir
  );
}

function pushKingPremoves(
  targets: Square[],
  origin: PremoveOrigin,
  color: PieceColor,
  fen: string
): void {
  for (const [df, dr] of QUEEN_DIRS) {
    pushSquare(
      targets,
      origin.from,
      origin.fileIndex + df,
      origin.rankIndex + dr
    );
  }
  const castling = fen.split(' ')[2] ?? '';
  const home = color === 'w' ? 'e1' : 'e8';
  if (origin.from !== home) return;
  const homeRank = color === 'w' ? 0 : 7;
  if (castling.includes(color === 'w' ? 'K' : 'k')) {
    pushSquare(targets, origin.from, 6, homeRank);
    pushSquare(targets, origin.from, 7, homeRank);
  }
  if (castling.includes(color === 'w' ? 'Q' : 'q')) {
    pushSquare(targets, origin.from, 2, homeRank);
    pushSquare(targets, origin.from, 0, homeRank);
  }
}

function geometricPremoveTargets(
  position: Position,
  fen: string,
  from: Square
): readonly Square[] {
  const piece = position[indexFromSquare(from)];
  if (piece === null || piece === undefined) return [];
  const origin: PremoveOrigin = {
    from,
    fileIndex: fileOf(from).charCodeAt(0) - 97,
    rankIndex: rankOf(from).charCodeAt(0) - 49,
  };
  const targets: Square[] = [];
  if (piece.type === 'p') {
    pushPawnPremoves(targets, origin, piece.color);
  } else if (piece.type === 'n') {
    for (const [df, dr] of KNIGHT_JUMPS) {
      pushSquare(targets, from, origin.fileIndex + df, origin.rankIndex + dr);
    }
  } else if (piece.type === 'b') {
    pushRays(targets, origin, DIAGONAL_DIRS);
  } else if (piece.type === 'r') {
    pushRays(targets, origin, ORTHOGONAL_DIRS);
  } else if (piece.type === 'q') {
    pushRays(targets, origin, QUEEN_DIRS);
  } else {
    pushKingPremoves(targets, origin, piece.color, fen);
  }
  return targets;
}

function playOnChess(chess: Chess, m: MoveInput): ChessJsMove {
  const input = {
    from: m.from,
    to: m.to,
    ...(m.promotion ? { promotion: m.promotion } : {}),
  };
  try {
    return chess.move(input);
  } catch (error) {
    const castle = castlingFromRookInput(chess, input);
    if (castle === null) throw error;
    return chess.move(castle);
  }
}

function statusOf(chess: Chess, hasLegalMoves: boolean, variantStudy: boolean) {
  const inCheck = chess.inCheck();
  const isCheckmate = inCheck && !hasLegalMoves;
  const isStalemate = !inCheck && !hasLegalMoves;
  const isDraw =
    !isCheckmate &&
    (isStalemate ||
      (!variantStudy && chess.isInsufficientMaterial()) ||
      chess.isDrawByFiftyMoves() ||
      (!variantStudy && chess.isThreefoldRepetition()));
  return {
    inCheck,
    isCheckmate,
    isStalemate,
    isDraw,
    isGameOver: isCheckmate || isDraw,
  };
}

type SnapshotConditions = {
  readonly hasLegalMoves: boolean;
  readonly variantStudy: boolean;
  readonly setup: Chess960Setup | null;
};

function snapshotOf(
  chess: Chess,
  lastMove: Move | null,
  status: SnapshotConditions,
  position: Position = positionFromChess(chess)
): ChessGameSnapshot {
  return {
    fen: positionWith(status.setup, chess.fen()),
    turn: chess.turn(),
    position,
    lastMove,
    ...statusOf(chess, status.hasLegalMoves, status.variantStudy),
  };
}

export class ChessGame {
  private readonly chess: Chess;
  private setup: Chess960Setup | null = null;
  private snapshot: ChessGameSnapshot;
  private readonly listeners = new Set<() => void>();

  constructor(
    initialFen?: string,
    private readonly variantStudy = false
  ) {
    this.chess = new Chess();
    if (initialFen !== undefined && validPosition(initialFen))
      this.load(initialFen);
    this.destinations = allDestinationsFrom(this.chess);
    this.snapshot = snapshotOf(this.chess, null, this.conditions());
    assert.nonEmptyString(
      this.snapshot.fen,
      'ChessGame: initial snapshot fen must be non-empty'
    );
  }

  getSnapshot = (): ChessGameSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private conditions(): SnapshotConditions {
    return {
      hasLegalMoves:
        this.destinations.size > 0 || (this.setup?.castles.length ?? 0) > 0,
      variantStudy: this.variantStudy,
      setup: this.setup,
    };
  }

  private load(fen: string): void {
    this.chess.load(standardFen(fen));
    this.setup = chess960Setup(fen);
  }

  private commit(lastMove: Move | null, position?: Position): void {
    assert.nonEmptyString(
      this.chess.fen(),
      'ChessGame: chess position fen must be non-empty'
    );
    this.destinations = allDestinationsFrom(this.chess);
    this.publish(snapshotOf(this.chess, lastMove, this.conditions(), position));
  }

  private publish(snapshot: ChessGameSnapshot): void {
    assert.nonEmptyString(
      snapshot.fen,
      'ChessGame: published snapshot fen must be non-empty'
    );
    if (snapshot.fen !== this.snapshot.fen) {
      this.premoveTargets.clear();
    }
    this.snapshot = snapshot;
    for (const listener of [...this.listeners]) listener();
  }

  private destinations: ReadonlyMap<Square, readonly Destination[]> = new Map<
    Square,
    readonly Destination[]
  >();
  private premoveTargets = new Map<Square, readonly Square[]>();

  private destinationsOf(from: Square): readonly Destination[] {
    return this.destinations.get(from) ?? [];
  }

  legalCapturesFrom(from: Square): readonly Square[] {
    return this.destinationsOf(from)
      .filter((d) => d.capture)
      .map((d) => d.to);
  }

  legalMovesFrom(from: Square): readonly Square[] {
    const out: Square[] = [];
    for (const d of this.destinationsOf(from)) {
      out.push(d.to);
      if (d.castle !== null) {
        const rook = squareOf(d.castle === 'k' ? 'h' : 'a', rankOf(from));
        if (!out.includes(rook)) out.push(rook);
      }
    }
    for (const to of castleTargets(this.setup, from))
      if (!out.includes(to)) out.push(to);
    return out;
  }

  /** Whether a king on `from` castles, now or as a premove, by going onto its own rook on `to`. */
  castlesOnto(from: Square, to: Square): boolean {
    const { position, turn } = this.snapshot;
    const king = position[indexFromSquare(from)];
    const rook = position[indexFromSquare(to)];
    if (king?.type !== 'k' || rook?.type !== 'r' || king.color !== rook.color)
      return false;
    if (king.color === turn) return this.legalMovesFrom(from).includes(to);
    return (
      this.setup !== null &&
      castlePremoves(this.setup, from, king.color === 'w').includes(to)
    );
  }

  premoveTargetsFrom(from: Square): readonly Square[] {
    const cached = this.premoveTargets.get(from);
    if (cached !== undefined) return cached;
    const fresh = this.computePremoveTargets(from);
    this.premoveTargets.set(from, fresh);
    return fresh;
  }

  private computePremoveTargets(from: Square): readonly Square[] {
    const { position, fen } = this.snapshot;
    const targets = geometricPremoveTargets(position, fen, from);
    const piece = position[indexFromSquare(from)];
    if (this.setup === null || piece?.type !== 'k') return targets;
    const castles = castlePremoves(this.setup, from, piece.color === 'w');
    return [...new Set([...targets, ...castles])];
  }

  moveRequiresPromotion(from: Square, to: Square): boolean {
    return this.destinationsOf(from).some((d) => d.to === to && d.promotion);
  }

  /** Plays a move on a Chess960 board, whose castles chess.js does not know. */
  private play960(m: MoveInput): Move | null {
    const before = this.snapshot.fen;
    const castle = castleMeant(this.setup, m.from, m.to);
    const move = castle
      ? castleMove(castle)
      : moveFromChessJs(playOnChess(this.chess, m));
    const action =
      castle?.uci ?? `${move.from}${move.to}${move.promotion ?? ''}`;
    const after = chess960After(before, action);
    if (after === null) return null;
    if (castle) this.load(after);
    else this.setup = chess960Setup(after);
    return move;
  }

  tryMove(m: MoveInput): TryMoveResult {
    let move: Move | null;
    try {
      move =
        this.setup === null
          ? moveFromChessJs(playOnChess(this.chess, m))
          : this.play960(m);
    } catch {
      return { ok: false };
    }
    if (move === null) return { ok: false };
    this.commit(move);
    const s = this.snapshot;
    return {
      ok: true,
      move,
      inCheck: s.inCheck,
      isCheckmate: s.isCheckmate,
      isStalemate: s.isStalemate,
      isDraw: s.isDraw,
      isGameOver: s.isGameOver,
    };
  }

  reset(nextFen?: string): void {
    if (nextFen !== undefined && nextFen === this.snapshot.fen) return;
    try {
      this.setup = null;
      if (nextFen) this.load(nextFen);
      else this.chess.reset();
    } finally {
      this.commit(null);
    }
  }

  applyExternalFen(nextFen: string): ApplyExternalFenResult | null {
    if (nextFen === this.snapshot.fen) return null;
    if (!validPosition(nextFen)) return null;
    const next = new Chess(standardFen(nextFen));
    if (positionWith(chess960Setup(nextFen), next.fen()) === this.snapshot.fen)
      return null;
    const position = positionFromChess(next);
    const inferred = inferLastMoveFromPositionDiff(
      this.snapshot.position,
      position
    );
    const moved =
      inferred !== null &&
      !this.snapshot.isGameOver &&
      next.turn() !== this.snapshot.turn &&
      this.reaches(inferred)
        ? inferred
        : null;
    this.load(nextFen);
    this.commit(moved, position);
    return {
      moved,
      inCheck: this.snapshot.inCheck,
      isCheckmate: this.snapshot.isCheckmate,
      isStalemate: this.snapshot.isStalemate,
      isGameOver: this.snapshot.isGameOver,
    };
  }

  private reaches(move: Move): boolean {
    if (this.setup !== null && move.castle !== undefined)
      return this.setup.castles.some(
        (castle) =>
          castle.king === move.from && castle.rook === move.castle?.rookFrom
      );
    return this.destinationsOf(move.from).some(
      (d) => d.to === move.to && d.promotion === (move.promotion !== undefined)
    );
  }

  clearLastMove(): void {
    if (this.snapshot.lastMove === null) return;
    this.publish({ ...this.snapshot, lastMove: null });
  }

  undo(): boolean {
    const res = this.chess.undo();
    if (res) this.commit(null);
    return res !== null;
  }

  pgn(): string {
    return this.chess.pgn();
  }

  loadPgn(pgnText: string): boolean {
    try {
      this.chess.loadPgn(pgnText);
      this.commit(null);
      return true;
    } catch {
      return false;
    }
  }
}
