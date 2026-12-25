import { type ActorDefinition, actorEntry } from '@platform/actor-shared/actor';
import { suggestChessMove } from '@product/chess-companion-shared/companion-suggestion';
import {
  ChessGameReviewer,
  type ChessVerdict,
} from '@product/chess-companion-shared/game-review';
import { searchChessReply } from './chess-bots';
import { chessContract, type Result, type Search } from './chess-computation';
import { ChessSecondLook } from './chess-second-look';

export const chessComputation: ActorDefinition<Search, Result, ChessVerdict> = {
  ...chessContract,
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

export default actorEntry(chessComputation);
