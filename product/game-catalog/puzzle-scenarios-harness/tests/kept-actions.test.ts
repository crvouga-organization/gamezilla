import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { replayPuzzleEvidence } from '@platform/turn-game-shared/game-puzzle-packs';
import {
  advanceAttemptHistory,
  attemptHistoryActions,
  currentAttemptState,
} from '@product/game-puzzle-shared/attempt-history';
import {
  type AttemptHistory,
  decodeAttemptHistory,
} from '@product/game-puzzle-shared/attempt-types';
import { PUZZLE_GAMES } from '../src/targets';

const EXAMPLES = [
  {
    id: 'numberlink',
    puzzle: 'numberlink-first-threads-01',
    moves: 3,
    optimal: 3,
  },
  { id: 'sokoban', puzzle: 'sokoban-starter-1', moves: 2, optimal: 2 },
  { id: 'word-tiles', puzzle: 'relay-hooks', moves: 3, optimal: null },
] as const;

for (const { id, puzzle, moves, optimal } of EXAMPLES) {
  const {
    content: game,
    puzzles,
    guide,
  } = present(
    PUZZLE_GAMES.find((g) => g.id === id),
    id
  );
  const { definition, witness } = present(
    puzzles.find((p) => p.id === puzzle),
    puzzle
  );
  const { rules } = game;
  const referee = present(guide.referee, 'independent puzzle rules');

  function start(): AttemptHistory {
    const first = rules.initial(definition);
    if (!first.accepted) throw new Error(`Cannot open ${puzzle}`);
    return { entries: [{ action: null, state: first.state }], cursor: 0 };
  }

  function checkRecord(
    history: AttemptHistory,
    actions: readonly string[],
    hints: number
  ) {
    const reopened = present(
      decodeAttemptHistory(JSON.stringify(history)),
      'a saved attempt'
    );
    const state = currentAttemptState(reopened);
    expect(state).toBe(currentAttemptState(history));
    expect(reopened.cursor).toBe(actions.length);
    expect(reopened.hintsUsed ?? 0).toBe(hints);
    expect(attemptHistoryActions(reopened)).toEqual(actions);
    expect(rules.validateState(definition, state).valid).toBe(true);
    expect(replayPuzzleEvidence(rules, definition, actions)).toEqual({
      valid: true,
      evidence: { actions, state },
    });
    if (optimal !== null)
      expect(game.moveTarget?.(definition, state)).toEqual({
        moves: actions.length,
        optimalMoves: optimal,
      });
    return reopened;
  }

  for (const manual of [0, 1, moves]) {
    test(`${id} solves with ${manual} manual moves and ${moves - manual} hints, with a valid and replayable position at every step`, () => {
      const model = present(referee.open(definition), 'an independent board');
      const hint = present(game.hint, 'a hint provider');
      let history = start();
      const actions: string[] = [];
      for (let i = 0; i < moves; i++) {
        const assisted = i >= manual;
        const state = currentAttemptState(history);
        expect(rules.complete(definition, state)).toBe(false);
        const action = present(
          assisted ? hint(definition, state) : witness[i],
          'a playable next action'
        );
        const expected = model.play(i, action);
        if ('refused' in expected)
          throw new Error(`${puzzle} forbids ${action}`);
        history = advanceAttemptHistory({
          game,
          definition,
          history,
          command: {
            kind: 'play',
            action,
            ...(assisted ? { hint: true } : {}),
          },
        });
        actions.push(action);
        history = checkRecord(
          history,
          actions,
          Math.max(0, actions.length - manual)
        );
        expect(referee.shown(currentAttemptState(history))).toBe(
          expected.board
        );
        expect(expected.solved).toBe(actions.length === moves);
        expect(rules.complete(definition, currentAttemptState(history))).toBe(
          expected.solved
        );
      }
    });
  }

  if (id === 'sokoban')
    test('Sokoban still offers a solution after a detour and distinguishes moves from the optimal count', () => {
      let history = start();
      const actions: string[] = [];
      for (const action of ['r', 'l']) {
        history = advanceAttemptHistory({
          game,
          definition,
          history,
          command: { kind: 'play', action },
        });
        actions.push(action);
        checkRecord(history, actions, 0);
      }
      for (const hints of [1, 2]) {
        const action = present(
          game.hint?.(definition, currentAttemptState(history)),
          'a hint after leaving the solution'
        );
        history = advanceAttemptHistory({
          game,
          definition,
          history,
          command: { kind: 'play', action, hint: true },
        });
        actions.push(action);
        checkRecord(history, actions, hints);
      }
      expect(actions).toEqual(['r', 'l', 'r', 'r']);
      expect(rules.complete(definition, currentAttemptState(history))).toBe(
        true
      );
    });

  test(`${id} counts a hint after undo and replays only the retained actions`, () => {
    const initial = start();
    const action = present(
      game.hint?.(definition, currentAttemptState(initial)),
      'first hint'
    );
    const played = advanceAttemptHistory({
      game,
      definition,
      history: initial,
      command: { kind: 'play', action, hint: true },
    });
    const undone = advanceAttemptHistory({
      game,
      definition,
      history: played,
      command: { kind: 'undo' },
    });
    const reopened = checkRecord(undone, [], 1);
    const opening = present(witness[0], 'manual first move');
    const replaced = advanceAttemptHistory({
      game,
      definition,
      history: reopened,
      command: { kind: 'play', action: opening },
    });
    checkRecord(replaced, [opening], 1);
    expect(rules.validateState(definition, 'broken').valid).toBe(false);
    expect(
      replayPuzzleEvidence(rules, definition, [opening, 'broken']).valid
    ).toBe(false);
  });
}
