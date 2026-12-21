import type { Color, FenFields } from '@pkgs/chess-rules-shared-ts/fen';
import { fenConsistencyError, parseFen } from '@pkgs/chess-rules-shared-ts/fen';
import { playUci } from '@pkgs/chess-rules-shared-ts/moves';
import { parseUci, tokenizeUciLine } from '@pkgs/chess-rules-shared-ts/uci';
import { fnv1a64Hex } from '@pkgs/room-root-shared-ts/hash-room-state';
import { Chess } from 'chess.js';
import { compareCodeUnit } from './code-unit-order';

export type Puzzle = {
  readonly id: string;
  readonly fen: string;
  readonly moves: readonly string[];
  readonly rating: number;
  readonly ratingDeviation: number;
  readonly popularity: number;
  readonly plays: number;
  readonly themes: readonly string[];
  readonly openingTags: readonly string[];
  readonly sourceGameUrl: string | null;
  readonly solverColor: Color;
  readonly positionKey: string;
};

export const PUZZLE_REJECTION_REASONS = [
  'missingField',
  'invalidFen',
  'malformedMove',
  'tooShort',
  'illegalMove',
  'oddLength',
  'invalidNumber',
] as const;

export type PuzzleRejectionReason = (typeof PUZZLE_REJECTION_REASONS)[number];

export type PuzzleValidation =
  | { readonly ok: true; readonly puzzle: Puzzle }
  | {
      readonly ok: false;
      readonly id: string;
      readonly reason: PuzzleRejectionReason;
      readonly detail: string;
    };

export type RawPuzzleFields = {
  readonly id: unknown;
  readonly fen: unknown;
  readonly moves: unknown;
  readonly rating: unknown;
  readonly ratingDeviation: unknown;
  readonly popularity: unknown;
  readonly plays: unknown;
  readonly themes: readonly string[];
  readonly openingTags: readonly string[];
  readonly gameUrl: unknown;
};

const INTEGER_RE = /^-?\d+$/;

function text(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'number' || typeof raw === 'bigint') return String(raw);
  return '';
}

function reject(
  id: string,
  reason: PuzzleRejectionReason,
  detail: string
): PuzzleValidation {
  return { ok: false, id, reason, detail };
}

export function solverColorOfFen(sideToMove: Color): Color {
  return sideToMove === 'w' ? 'b' : 'w';
}

export function puzzlePositionKey(
  fenFields: readonly string[],
  moves: readonly string[]
): string {
  return fnv1a64Hex(`${fenFields.slice(0, 4).join(' ')}|${moves.join(' ')}`);
}

type NumberCells = Pick<
  Puzzle,
  'rating' | 'ratingDeviation' | 'popularity' | 'plays'
>;

function readNumbers(raw: RawPuzzleFields): NumberCells | string {
  const cells = {
    rating: text(raw.rating),
    ratingDeviation: text(raw.ratingDeviation),
    popularity: text(raw.popularity),
    plays: text(raw.plays),
  };
  for (const [name, cell] of Object.entries(cells)) {
    if (!INTEGER_RE.test(cell) || !Number.isSafeInteger(Number(cell)))
      return `${name} '${cell}' is not an integer`;
    if (name === 'popularity' && Math.abs(Number(cell)) > 100)
      return 'Popularity must be between -100 and 100';
    if (name !== 'popularity' && Number(cell) < 0) {
      return `${name} ${cell} is negative`;
    }
  }
  return {
    rating: Number(cells.rating),
    ratingDeviation: Number(cells.ratingDeviation),
    popularity: Number(cells.popularity),
    plays: Number(cells.plays),
  };
}

type LineCheck =
  | { readonly ok: true; readonly moves: readonly string[] }
  | {
      readonly ok: false;
      readonly reason: PuzzleRejectionReason;
      readonly detail: string;
    };

function hasImpossibleMaterial(chess: Chess, color: Color): boolean {
  const bishops = chess.findPiece({ color, type: 'b' });
  const light = bishops.filter(
    (square) => chess.squareColor(square) === 'light'
  ).length;
  const promoted =
    Math.max(0, light - 1) +
    Math.max(0, bishops.length - light - 1) +
    Math.max(0, chess.findPiece({ color, type: 'q' }).length - 1) +
    Math.max(0, chess.findPiece({ color, type: 'r' }).length - 2) +
    Math.max(0, chess.findPiece({ color, type: 'n' }).length - 2);
  return chess.findPiece({ color, type: 'p' }).length + promoted > 8;
}

function positionError(chess: Chess): string | null {
  const king = chess.findPiece({
    type: 'k',
    color: solverColorOfFen(chess.turn()),
  })[0];
  if (!king || chess.isAttacked(king, chess.turn()))
    return 'The previous mover left their king in check';
  if (hasImpossibleMaterial(chess, 'w') || hasImpossibleMaterial(chess, 'b'))
    return 'The position requires more than eight pawns on one side';
  return null;
}

function checkLine(fen: string, tokens: readonly string[]): LineCheck {
  const malformed = tokens.findIndex((token) => parseUci(token) === null);
  if (malformed >= 0) {
    return {
      ok: false,
      reason: 'malformedMove',
      detail: `ply ${malformed}: '${tokens[malformed]}' is not UCI`,
    };
  }
  if (tokens.length < 2) {
    return {
      ok: false,
      reason: 'tooShort',
      detail: `${tokens.length} move(s); need the setup move and a solver reply`,
    };
  }
  const chess = new Chess(fen);
  const detail = positionError(chess);
  if (detail !== null) return { ok: false, reason: 'invalidFen', detail };
  const canonical: string[] = [];
  for (const [ply, token] of tokens.entries()) {
    const san = chess.isGameOver() ? null : playUci(chess, token);
    if (san === null) {
      return {
        ok: false,
        reason: 'illegalMove',
        detail: `ply ${ply}: ${token} is illegal in ${chess.fen()}`,
      };
    }
    if (!Number.isSafeInteger(chess.moveNumber()))
      return {
        ok: false,
        reason: 'invalidFen',
        detail: 'Unsafe fullmove number during replay',
      };
    canonical.push(canonicalUci(token, san));
  }
  if (tokens.length % 2 !== 0) {
    return {
      ok: false,
      reason: 'oddLength',
      detail: `${tokens.length} plies: the line ends on the opponent's move`,
    };
  }
  return { ok: true, moves: canonical };
}

function canonicalUci(token: string, san: string): string {
  if (!san.startsWith('O-O')) return token;
  const from = token.slice(0, 2);
  const file = san.startsWith('O-O-O') ? 'c' : 'g';
  return `${from}${file}${from[1] ?? ''}`;
}

function uniqueSorted(values: readonly string[]): readonly string[] {
  return [...new Set(values.filter((v) => v.length > 0))].sort(compareCodeUnit);
}

function consistencyError(fields: FenFields): string | null {
  if (
    ![fields.fullmoveNumber, fields.halfmoveClock].every(Number.isSafeInteger)
  )
    return 'Unsafe move counters';
  if (fields.enPassant !== '-' && fields.halfmoveClock !== 0)
    return 'An en-passant target requires a reset halfmove clock';
  const inconsistent = fenConsistencyError(fields);
  return inconsistent === null
    ? null
    : `${inconsistent.field}: ${inconsistent.message}`;
}

export function validatePuzzleFields(raw: RawPuzzleFields): PuzzleValidation {
  const id = text(raw.id);
  const fen = text(raw.fen).split(/\s+/).join(' ');
  const movesText = text(raw.moves);
  if (id.length === 0 || fen.length === 0 || movesText.length === 0) {
    return reject(id, 'missingField', 'id, fen and moves are required');
  }
  const parsed = parseFen(fen);
  if (!parsed.ok) {
    return reject(
      id,
      'invalidFen',
      `${parsed.error.field}: ${parsed.error.message}`
    );
  }
  const problem = consistencyError(parsed.fields);
  if (problem !== null) return reject(id, 'invalidFen', problem);
  const line = checkLine(fen, tokenizeUciLine(movesText));
  if (!line.ok) return reject(id, line.reason, line.detail);
  const numbers = readNumbers(raw);
  if (typeof numbers === 'string') return reject(id, 'invalidNumber', numbers);
  const gameUrl = text(raw.gameUrl);
  return {
    ok: true,
    puzzle: {
      id,
      fen,
      moves: line.moves,
      ...numbers,
      themes: uniqueSorted(raw.themes),
      openingTags: uniqueSorted(raw.openingTags),
      sourceGameUrl: gameUrl.length > 0 ? gameUrl : null,
      solverColor: solverColorOfFen(parsed.fields.sideToMove),
      positionKey: puzzlePositionKey(fen.split(' '), line.moves),
    },
  };
}
