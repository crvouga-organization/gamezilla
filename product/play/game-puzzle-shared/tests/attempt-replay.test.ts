import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import {
  readAttemptPosition,
  readContentAttempt,
} from '@product/game-puzzle-shared/attempt-store';
import { changePuzzleAttemptMutation } from '@product/game-puzzle-shared/change-attempt-mutation';
import { choosePuzzleContinuationMutation } from '@product/game-puzzle-shared/choose-attempt-position-mutation';
import { startPuzzlePlaytestMutation } from '@product/game-puzzle-shared/start-playtest-mutation';
import { createContentFixture, withContentFixture } from './content-fixture';

// regression: puzzle-pending-position-rebase-loses-head
test('replaying a pending position restores its head after an earlier snapshot preserves that position', async () => {
  await withContentFixture(async (f) => {
    await createContentFixture(f, { id: 'river', title: 'River' });
    await f.db.transaction((tx) =>
      startPuzzlePlaytestMutation(f.puzzlePacksCatalog).run(
        { tx, env: f.env },
        {
          documentId: 'river',
          draftId: 'river-first',
          attemptId: 'attempt',
          positionId: 'start',
        }
      )
    );
    const change = changePuzzleAttemptMutation(f.puzzlePacksCatalog);
    const move = {
      attemptId: 'attempt',
      parentId: 'start',
      positionId: 'one',
      command: { kind: 'play' as const, action: 'take1' },
    };
    await f.db.transaction((tx) => change.run({ tx, env: f.env }, move));
    const saved = await readAttemptPosition(
      f.db,
      present(
        await readContentAttempt(f.db, 'attempt'),
        "(await readContentAttempt(f.db, 'attempt'))"
      ),
      'one'
    );
    await f.db.run(
      sql`UPDATE puzzle_content_attempts SET current_position_id = ${'start'} WHERE id = ${'attempt'}`
    );
    await f.db.transaction((tx) => change.run({ tx, env: f.env }, move));
    expect(
      (await readContentAttempt(f.db, 'attempt'))?.current_position_id
    ).toBe('one');
    expect(
      await readAttemptPosition(
        f.db,
        present(
          await readContentAttempt(f.db, 'attempt'),
          "(await readContentAttempt(f.db, 'attempt'))"
        ),
        'one'
      )
    ).toEqual(saved);
    await f.db.transaction((tx) =>
      change.run(
        { tx, env: f.env },
        { ...move, parentId: 'one', positionId: 'two' }
      )
    );
    await f.db.transaction((tx) => change.run({ tx, env: f.env }, move));
    expect(
      (await readContentAttempt(f.db, 'attempt'))?.current_position_id
    ).toBe('two');
  });
});

async function recordAttemptChangeWrites(
  f: Parameters<Parameters<typeof withContentFixture>[0]>[0],
  args: Parameters<ReturnType<typeof changePuzzleAttemptMutation>['run']>[1]
): Promise<readonly string[]> {
  const change = changePuzzleAttemptMutation(f.puzzlePacksCatalog);
  const writeSql: string[] = [];
  await f.db.transaction((tx) => {
    const recording = {
      ...tx,
      run: (query: Parameters<typeof tx.run>[0]) => {
        writeSql.push(query.sql.replace(/\s+/g, ' ').trim());
        return tx.run(query);
      },
    };
    return change.run({ tx: recording, env: f.env }, args);
  });
  return writeSql;
}

test('changePuzzleAttempt writes position and attempt without a conflicting follow-up position update and marks stale parents conflicted', async () => {
  await withContentFixture(async (f) => {
    await createContentFixture(f, { id: 'harbor', title: 'Harbor' });
    await f.db.transaction((tx) =>
      startPuzzlePlaytestMutation(f.puzzlePacksCatalog).run(
        { tx, env: f.env },
        {
          documentId: 'harbor',
          draftId: 'harbor-first',
          attemptId: 'attempt-harbor',
          positionId: 'start',
        }
      )
    );

    const freshWrites = await recordAttemptChangeWrites(f, {
      attemptId: 'attempt-harbor',
      parentId: 'start',
      positionId: 'move-1',
      command: { kind: 'play', action: 'take1' },
    });
    expect(
      freshWrites.filter((statement) =>
        statement.startsWith('UPDATE puzzle_content_positions')
      )
    ).toEqual([]);
    const movedAttempt = present(
      await readContentAttempt(f.db, 'attempt-harbor'),
      'moved attempt'
    );
    expect(movedAttempt.current_position_id).toBe('move-1');
    expect(
      Boolean(
        (await readAttemptPosition(f.db, movedAttempt, 'move-1'))?.conflicted
      )
    ).toBe(false);

    const staleWrites = await recordAttemptChangeWrites(f, {
      attemptId: 'attempt-harbor',
      parentId: 'start',
      positionId: 'stale-branch',
      command: { kind: 'play', action: 'take2' },
    });
    expect(staleWrites).toHaveLength(1);
    expect(staleWrites[0]).toMatch(/^INSERT INTO puzzle_content_positions\b/);
    const afterStale = present(
      await readContentAttempt(f.db, 'attempt-harbor'),
      'attempt after stale move'
    );
    expect(afterStale.current_position_id).toBe('move-1');
    expect(
      Boolean(
        (await readAttemptPosition(f.db, afterStale, 'stale-branch'))
          ?.conflicted
      )
    ).toBe(true);
  });
});

test('choosePuzzleContinuation refuses when the server head update matches zero rows', async () => {
  await withContentFixture(async (f) => {
    await createContentFixture(f, { id: 'cove', title: 'Cove' });
    await f.db.transaction((tx) =>
      startPuzzlePlaytestMutation(f.puzzlePacksCatalog).run(
        { tx, env: f.env },
        {
          documentId: 'cove',
          draftId: 'cove-first',
          attemptId: 'attempt-cove',
          positionId: 'start',
        }
      )
    );
    const serverEnv = { ...f.env, serverNow: f.env.now };
    await expect(
      f.db.transaction((tx) => {
        const raced = {
          ...tx,
          run: (query: Parameters<typeof tx.run>[0]) =>
            query.sql.includes('UPDATE puzzle_content_attempts')
              ? Promise.resolve({ changes: 0, lastInsertRowid: 0 })
              : tx.run(query),
        };
        return choosePuzzleContinuationMutation.run(
          { tx: raced, env: serverEnv },
          {
            attemptId: 'attempt-cove',
            expectedPositionId: 'start',
            positionId: 'start',
            continuationId: 'cont-1',
          }
        );
      })
    ).rejects.toThrow('Your chosen continuation changed');
  });
});
