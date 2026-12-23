import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  ChessGameReviewer,
  type ChessReviewMove,
  type ChessVerdict,
} from '@pkgs/chess-companion-shared-ts/game-review';
import { isRegretted } from '@pkgs/turn-game-shared-ts/game-companion';

const GLANCE_NODES = 12_000;
const SECOND_LOOK_NODES = 40_000;

export class ChessSecondLook {
  readonly total: number;
  private readonly glance: ChessGameReviewer;
  private again: ChessGameReviewer | null = null;
  private sure: { readonly verdict: ChessVerdict | null } | null = null;

  constructor(
    private readonly moves: readonly ChessReviewMove[],
    private ply: number
  ) {
    assert.nonNegativeInteger(
      ply,
      'chess second look starting ply must be a non-negative integer'
    );
    this.glance = new ChessGameReviewer(moves, {
      from: ply,
      nodes: GLANCE_NODES,
    });
    this.total = this.glance.total;
  }

  think(): boolean {
    if (this.sure !== null) return true;
    if (this.again !== null) return this.again.think();
    if (!this.glance.think()) return false;
    return this.weigh(this.glance.next());
  }

  next(): ChessVerdict | null {
    assert.nonNegativeInteger(
      this.ply,
      'chess second look ply must be a non-negative integer'
    );
    if (this.sure === null && this.again === null)
      this.weigh(this.glance.next());
    const verdict = this.again?.next() ?? this.sure?.verdict ?? null;
    this.again = null;
    this.sure = null;
    return verdict;
  }

  private weigh(verdict: ChessVerdict | null): boolean {
    assert.nonNegativeInteger(
      this.ply,
      'chess second look ply must be a non-negative integer'
    );
    const from = this.ply;
    this.ply += 1;
    if (verdict === null || !isRegretted(verdict.grade)) {
      this.sure = { verdict };
      return true;
    }
    this.again = new ChessGameReviewer(this.moves.slice(0, this.ply), {
      from,
      nodes: SECOND_LOOK_NODES,
    });
    return false;
  }
}
