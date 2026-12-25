import { expect, test } from 'bun:test';
import { openActor } from '@platform/actor-shared/actor';
import {
  ChessGameReviewer,
  type ChessVerdict,
} from '@product/chess-companion-shared/game-review';
import { chessComputation } from '../src/chess-computation.actor';
import { chessRules as rules } from '../src/chess-rules';

const actions = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
const moves = rules.moves(rules.replay(actions, actions.length), '', actions);

test('local actor streams the engine verdicts in move order', async () => {
  const actor = openActor(chessComputation, { host: () => null });
  const raw = moves.map((m) => ({
    uci: m.action ?? '',
    san: m.label,
    before: m.before,
    after: m.after,
  }));
  const reference = new ChessGameReviewer(raw);
  const events: ChessVerdict[] = [];
  try {
    const result = await actor.ask(
      { kind: 'review', moves: raw, from: 0, quick: false },
      { onEvent: (v) => events.push(v) }
    );
    expect(result).toEqual({ kind: 'review', count: raw.length });
    expect(raw.map(() => reference.next())).toEqual(events);
    expect(
      chessComputation.input({
        kind: 'review',
        moves: raw,
        from: -1,
        quick: false,
      })
    ).toBe(false);
  } finally {
    actor.stop();
  }
});
