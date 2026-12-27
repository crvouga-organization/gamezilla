import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import { attemptHistoryStates } from '@product/game-puzzle-shared/attempt-history';
import type { Attempt } from './attempt';

export const RECOVERED_ATTEMPT: SystemInvariant<Attempt> = {
  id: 'puzzle.complete-history-recovers-after-partial-read',
  contract:
    'After an incomplete read, opening the complete record restores the same moves, positions, undo and redo choices and hint count.',
  basis:
    'product/puzzles/specs/keep-attempts.feature and product/game-catalog/puzzle-scenarios-harness/tests/kept-actions.test.ts',
  evidence:
    'the independently kept actions and positions at each interruption and the history opened from its complete record',
  scope:
    'each incomplete read in a puzzle attempt, including earlier attempts after a restart',
  domain: 'recovery',
  guarantee: 'recovery',
  timing: 'settled',
  severity: 'high',
  trust: 'proven',
  needs: [],
  check: ({ surface: { interrupted, game, puzzle } }) => {
    for (const { saved, kept, cursor, hints } of interrupted) {
      const history = game.desk.reopen(saved);
      const states =
        history &&
        attemptHistoryStates({
          game: game.content,
          definition: puzzle.definition,
          history,
        });
      const wrong = kept.findIndex(
        ({ action, state }, at) =>
          states?.[at] !== state ||
          history?.entries[at]?.action !== (at === 0 ? null : action)
      );
      if (
        history === null ||
        history.cursor !== cursor ||
        history.entries[cursor]?.state !== kept[cursor]?.state ||
        (history.hintsUsed ?? 0) !== hints ||
        history.entries.length !== kept.length ||
        wrong !== -1
      )
        throw new BrokenContract(
          'The complete record did not restore the kept attempt after an incomplete read',
          JSON.stringify({
            puzzle: puzzle.id,
            cursor,
            hints,
            length: kept.length,
            wrong,
            expected: kept[wrong],
            history,
          })
        );
    }
  },
};
