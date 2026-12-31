import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  MutationUploadQueue,
  type MutationUploadRow,
} from '@platform/sync-engine-client/mutation-upload-queue';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import {
  flattenPuzzleRatingArgs,
  ratePuzzleAttemptArgs,
} from '@product/game-puzzle-shared/batch-puzzle-rating';
import {
  CLIENT,
  openClient,
  seedPuzzle,
  solvePuzzle,
  type TestDb,
} from './rated-solving';

const PUZZLES = Array.from({ length: 9 }, (_, at) => `chess/p${String(at)}`);

async function turns(count: number): Promise<void> {
  for (let turn = 0; turn < count; turn += 1) await Promise.resolve();
}

function answeringAfter(store: TestDb, delay: number): TestDb {
  return Object.assign(Object.create(store), {
    query: async (query: Parameters<TestDb['query']>[0]) => {
      const rows = await store.query(query);
      await turns(delay);
      return rows;
    },
  });
}

function ratedPuzzles(rows: readonly MutationUploadRow[]): readonly string[] {
  return rows
    .filter((row) => row.name === 'ratePuzzleAttempt')
    .flatMap((row) =>
      flattenPuzzleRatingArgs(ratePuzzleAttemptArgs.parse(JSON.parse(row.args)))
    )
    .map((rating) => rating.puzzleId)
    .sort();
}

async function openPhone(answerDelay: number) {
  let wake = (): void => undefined;
  const ctx = await openClient(() => wake());
  const { clock, timers } = createHarnessClock({ startMs: ctx.nowMs() });
  const sent: MutationUploadRow[] = [];
  const errors: string[] = [];
  const queue = new MutationUploadQueue({
    db: answeringAfter(ctx.db, answerDelay),
    bus: createTableChangeBus(),
    clientId: () => CLIENT,
    postBatch: async (rows) => {
      sent.push(...rows);
      return {
        ok: true,
        serverTimeMs: clock.now(),
        verdicts: rows.map(({ id }) => ({ mutationId: id, status: 'applied' })),
        ackSeq: sent.length,
      };
    },
    onError: (error) => errors.push(String(error)),
    timers,
    now: clock.now,
  });
  wake = () => queue.wake();
  return { ctx, clock, queue, sent, errors };
}

async function shareNineSolves(answerDelay: number) {
  const { ctx, clock, queue, sent, errors } = await openPhone(answerDelay);
  try {
    for (const puzzleId of PUZZLES) await seedPuzzle(ctx.db, puzzleId);
    queue.start();
    for (const puzzleId of PUZZLES)
      await solvePuzzle(ctx, puzzleId, `attempt-${puzzleId}`);
    for (let step = 0; step < 20; step += 1) {
      await turns(300);
      if (step === 5) await queue.shareWaiting();
      clock.advance(1_000);
    }
    return { errors, rated: ratedPuzzles(sent) };
  } finally {
    await queue.stop();
    await ctx.db.disconnect();
  }
}

// regression: rating-joined-while-sharing-stops-the-upload
test.each([0, 10, 20, 30, 40, 50, 60, 80, 100])(
  'a rating that joins an earlier one while the queue is read is sent once, without an error (answers after %i turns)',
  async (answerDelay) => {
    expect(await shareNineSolves(answerDelay)).toEqual({
      errors: [],
      rated: PUZZLES,
    });
  }
);
