// @io-wall-ok timers
import { expect, test } from 'bun:test';
import { choosePuzzleContinuationMutation } from '@libs/game-puzzle-shared-ts/choose-attempt-position-mutation';
import { restartPuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/restart-attempt-mutation';
import { startPuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/start-attempt-mutation';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { attachRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { createPuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';

const CATALOG = createPuzzleContentCatalog([]);
const POSITION = { attemptId: 'attempt', positionId: 'position' };

const READ_AHEAD: readonly [string, (tx: SqlTx) => void][] = [
  [
    'starting',
    (tx) =>
      startPuzzleAttemptMutation(CATALOG).readAhead?.(tx, {
        ...POSITION,
        revisionId: 'edition',
        packRevisionId: 'pack',
      }),
  ],
  [
    'restarting',
    (tx) =>
      restartPuzzleAttemptMutation(CATALOG).readAhead?.(tx, {
        ...POSITION,
        earlierAttemptId: 'earlier',
      }),
  ],
  [
    'continuing',
    (tx) =>
      choosePuzzleContinuationMutation.readAhead?.(tx, {
        ...POSITION,
        expectedPositionId: 'position',
        continuationId: 'continuation',
      }),
  ],
];

test.each(READ_AHEAD)(
  'when the database refuses what %s an attempt reads ahead, nothing is left unhandled',
  async (_what, readAhead) => {
    const unhandled: unknown[] = [];
    const note = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', note);
    try {
      let refusals = 0;
      const refuse = (): Promise<never> => {
        refusals += 1;
        return Promise.reject(new Error('current transaction is aborted'));
      };
      readAhead(attachRequestReadScope<SqlTx>({ query: refuse, run: refuse }));
      await Bun.sleep(0);
      expect(refusals).toBeGreaterThan(1);
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', note);
    }
  }
);
