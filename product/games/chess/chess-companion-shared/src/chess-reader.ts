import { assert } from '@platform/assert-shared/singleton';
import {
  boardAt,
  drawnOnBoard,
} from '@product/chess-rules-shared/position-reading';
import { moveUci } from './engine-move-code';
import { EngineSearch, mateDistance } from './engine-search';
import { finished, type Slices } from './slices';

export type Reading = {
  readonly score: number;
  readonly mate: number | null;
  readonly best: string;
  readonly raw: number;
};

const REVIEW_NODES = 24_000;
const REVIEW_DEPTH = 14;
const SLOPE = 0.003_682_08;

function winningShare(score: number): number {
  return 1 / (1 + Math.exp(-SLOPE * score));
}

export function shareOf(reading: Reading): number {
  if (reading.mate !== null) return reading.mate > 0 ? 1 : 0;
  return reading.score < -20_000 ? 0 : winningShare(reading.score);
}

export class ChessReader {
  private search: EngineSearch | null = null;
  private readonly nodes: number;

  constructor(nodes = REVIEW_NODES) {
    assert.positiveInteger(
      nodes,
      'chess reader node budget must be a positive integer'
    );
    this.nodes = nodes;
  }

  read(fen: string): Reading | null {
    return finished(this.reading(fen));
  }

  *reading(fen: string, without = 0): Slices<Reading | null> {
    assert.nonEmptyString(fen, 'chess reading requires a non-empty FEN');
    if (drawnOnBoard(fen)) return { score: 0, mate: null, best: '', raw: 0 };
    this.search = this.search?.turnTo(fen) ?? new EngineSearch(fen);
    const run = yield* this.search.search({
      depth: REVIEW_DEPTH,
      nodes: this.nodes,
      without,
    });
    if (run === null) return null;
    const mated = run.move === 0 && run.score < 0;
    return {
      score: run.score,
      mate: mated ? null : mateDistance(run.score),
      best: run.move === 0 ? '' : moveUci(run.move),
      raw: run.move,
    };
  }
}

export function studyVariations(fen: string) {
  const board = boardAt(fen);
  if (board.isCheckmate() || drawnOnBoard(fen)) return [];
  const engine = new EngineSearch(fen);
  const sign = board.turn() === 'w' ? 1 : -1;
  const lines = [];
  let without = 0;
  for (let rank = 0; rank < 2; rank++) {
    const found = engine.best({ depth: 8, nodes: 6000, without });
    if (!found?.move) break;
    without = found.move;
    const actions = engine.line(found.move, 5);
    if (!actions.length) break;
    const score = found.score * sign;
    lines.push({ actions, score, mate: mateDistance(score) });
  }
  return lines;
}
