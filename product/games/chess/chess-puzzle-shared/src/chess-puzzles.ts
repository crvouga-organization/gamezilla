import type {
  PuzzleFeedCapability,
  PuzzleRecord,
} from '@platform/turn-game-shared/game-puzzle-feed';
import { isSquare } from '@product/chess-board-core-shared/geometry';
import { isSamePosition } from '@product/chess-rules-shared/fen';
import { applyUci } from '@product/chess-rules-shared/moves';
import { parseUci } from '@product/chess-rules-shared/uci';
import { chessDaily } from './chess-daily-puzzles';
import { lichessPuzzleSource } from './puzzle-records';
import { puzzlePositionKey, validatePuzzleFields } from './puzzle-validation';

function fieldsOf(record: PuzzleRecord) {
  return {
    id: record.id,
    fen: record.position,
    moves: record.line.join(' '),
    rating: record.rating,
    ratingDeviation: record.ratingDeviation,
    popularity: record.popularity,
    plays: record.plays,
    themes: record.themes,
    openingTags: [],
    gameUrl: null,
  };
}

function canonical(position: string, action: string): string {
  const spelled = action.trim().toLowerCase();
  const played = applyUci(position, spelled);
  return played.ok ? played.uci : spelled;
}

function possibleCastleAlias(action: string): boolean {
  return /^e(?:1[ah]1|8[ah]8)$/i.test(action.trim());
}

function positionKey(record: PuzzleRecord): string {
  const line = record.line.map((action) => action.trim().toLowerCase());
  if (line.some(possibleCastleAlias)) {
    const verdict = validatePuzzleFields(fieldsOf(record));
    if (verdict.ok) return verdict.puzzle.positionKey;
  }
  return puzzlePositionKey(record.position.trim().split(/\s+/), line);
}

export const chessPuzzles: PuzzleFeedCapability = {
  namespace: '',
  daily: chessDaily,
  content: {
    validate(record) {
      if (record.position !== record.position.trim())
        return {
          ok: false,
          reason: 'invalidFen',
          detail: 'Trim the FEN before storing the puzzle',
        };
      if (record.line.some((action) => parseUci(action) === null))
        return {
          ok: false,
          reason: 'malformedMove',
          detail: 'Expected one UCI move per ply',
        };
      const verdict = validatePuzzleFields(fieldsOf(record));
      return verdict.ok
        ? { ok: true }
        : { ok: false, reason: verdict.reason, detail: verdict.detail };
    },
    positionKey,
  },
  judge: {
    canonical,
    samePosition: isSamePosition,
  },
  marks(position, action) {
    const move = parseUci(
      possibleCastleAlias(action) ? canonical(position, action) : action
    );
    return move === null ? null : { from: move.from, to: move.to };
  },
  isCell: isSquare,
  source: lichessPuzzleSource,
};
