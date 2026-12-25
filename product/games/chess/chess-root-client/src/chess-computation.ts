import type { ActorDefinition } from '@platform/async-shared/actor';
import { MOVE_GRADES } from '@platform/turn-game-shared/game-companion';
import {
  type ChessSuggestion,
  suggestChessMove,
} from '@product/chess-companion-shared/companion-suggestion';
import {
  ChessGameReviewer,
  type ChessReviewMove,
  type ChessVerdict,
} from '@product/chess-companion-shared/game-review';
import {
  type ChessReply,
  searchChessReply,
} from '@product/chess-match-shared/chess-bots';
import { ChessSecondLook } from './chess-second-look';

export type Search =
  | {
      kind: 'review';
      moves: readonly ChessReviewMove[];
      from: number;
      quick: boolean;
    }
  | { kind: 'hint'; position: string }
  | { kind: 'reply'; position: string; strength: 'medium' | 'hard' };

export type Result =
  | { kind: 'review'; count: number }
  | { kind: 'hint'; suggestion: ChessSuggestion | null }
  | { kind: 'reply'; choice: ChessReply | null };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function move(value: unknown): value is ChessReviewMove {
  return (
    record(value) &&
    typeof value['uci'] === 'string' &&
    typeof value['san'] === 'string' &&
    typeof value['before'] === 'string' &&
    typeof value['after'] === 'string'
  );
}

function input(value: unknown): value is Search {
  if (!record(value)) return false;
  if (value['kind'] === 'review')
    return (
      Array.isArray(value['moves']) &&
      value['moves'].every(move) &&
      typeof value['quick'] === 'boolean' &&
      typeof value['from'] === 'number' &&
      Number.isSafeInteger(value['from']) &&
      value['from'] >= 0 &&
      value['from'] <= value['moves'].length
    );
  return (
    typeof value['position'] === 'string' &&
    (value['kind'] === 'hint' ||
      (value['kind'] === 'reply' &&
        (value['strength'] === 'medium' || value['strength'] === 'hard')))
  );
}

function output(value: unknown): value is Result {
  if (!record(value)) return false;
  if (value['kind'] === 'review')
    return (
      typeof value['count'] === 'number' &&
      Number.isSafeInteger(value['count']) &&
      value['count'] >= 0
    );
  if (value['kind'] === 'reply') {
    const choice = value['choice'];
    return (
      choice === null ||
      (record(choice) &&
        typeof choice['best'] === 'string' &&
        (choice['alternative'] === null ||
          typeof choice['alternative'] === 'string'))
    );
  }
  const hint = value['suggestion'];
  return (
    value['kind'] === 'hint' &&
    (hint === null ||
      (record(hint) &&
        typeof hint['uci'] === 'string' &&
        typeof hint['san'] === 'string' &&
        typeof hint['piece'] === 'string' &&
        typeof hint['from'] === 'string' &&
        Array.isArray(hint['movable']) &&
        Array.isArray(hint['merits']) &&
        (hint['mate'] === null || typeof hint['mate'] === 'number')))
  );
}

function event(value: unknown): value is ChessVerdict {
  if (!record(value)) return false;
  const better = value['better'];
  return (
    (value['side'] === 'white' || value['side'] === 'black') &&
    MOVE_GRADES.some((grade) => grade === value['grade']) &&
    typeof value['score'] === 'string' &&
    Number.isFinite(value['accuracy']) &&
    Number.isFinite(value['whiteShare']) &&
    Number.isFinite(value['shareBefore']) &&
    Number.isFinite(value['shareAfter']) &&
    typeof value['retakes'] === 'boolean' &&
    (value['opening'] === null || typeof value['opening'] === 'string') &&
    Array.isArray(value['merits']) &&
    Array.isArray(value['faults']) &&
    (better === null ||
      (record(better) &&
        typeof better['uci'] === 'string' &&
        typeof better['san'] === 'string' &&
        Array.isArray(better['merits'])))
  );
}

export const chessComputation: ActorDefinition<Search, Result, ChessVerdict> = {
  name: 'chess-computation',
  input,
  output,
  event,
  create:
    () =>
    (request, { signal, emit }) => {
      if (request.kind === 'hint')
        return { kind: 'hint', suggestion: suggestChessMove(request.position) };
      if (request.kind === 'reply')
        return {
          kind: 'reply',
          choice: searchChessReply(
            request.position,
            request.strength,
            () => true
          ),
        };
      const { moves, from, quick } = request;
      const reviewer = quick
        ? new ChessSecondLook(moves, from)
        : new ChessGameReviewer(moves, { from });
      for (let i = 0; i < reviewer.total; i++) {
        signal.throwIfAborted();
        const verdict = reviewer.next();
        if (!verdict) throw new Error('Incomplete chess review');
        emit(verdict);
      }
      return { kind: 'review', count: reviewer.total };
    },
};
