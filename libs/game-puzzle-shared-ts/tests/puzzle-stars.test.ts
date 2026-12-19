import { expect, test } from 'bun:test';
import { readAttemptLibrary } from '@libs/game-puzzle-shared-ts/attempt-library';
import { changePuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/change-attempt-mutation';
import {
  moveStarDeductions,
  savedStars,
  solveStars,
  twoStarMoveLimit,
} from '@libs/game-puzzle-shared-ts/puzzle-stars';
import { startPuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/start-attempt-mutation';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { createPuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import { withContentFixture } from './content-fixture';
import { pileContent } from './pile-game';

function createPacedPileContent(): PuzzleContent {
  const base = pileContent('paced');
  return {
    ...base,
    rules: {
      ...base.rules,
      initial: (definition) => {
        const start = base.rules.initial(definition);
        return start.accepted
          ? { accepted: true, state: `${start.state}:0` }
          : start;
      },
      validateState: (definition, state) =>
        base.rules.validateState(
          definition,
          state.slice(0, state.lastIndexOf(':'))
        ),
      apply: (definition, state, action) => {
        const last = state.lastIndexOf(':');
        const moves = Number(state.slice(last + 1));
        const next = base.rules.apply(definition, state.slice(0, last), action);
        return next.accepted
          ? { accepted: true, state: `${next.state}:${moves + 1}` }
          : next;
      },
      complete: (definition, state) =>
        base.rules.complete(definition, state.slice(0, state.lastIndexOf(':'))),
    },
    moveTarget: (definition, state) => ({
      moves: Number(state.slice(state.lastIndexOf(':') + 1)),
      optimalMoves: Math.ceil(Number(definition.split(':')[1]) / 2),
    }),
  };
}

test('optimal moves earn 3 stars, slight detours earn 2, and excessive moves earn 1', () => {
  expect(twoStarMoveLimit(2)).toBe(4);
  expect(twoStarMoveLimit(16)).toBe(20);
  expect(twoStarMoveLimit(25)).toBe(32);

  expect(moveStarDeductions({ moves: 16, optimalMoves: 16 })).toBe(0);
  expect(moveStarDeductions({ moves: 14, optimalMoves: 16 })).toBe(0);
  expect(moveStarDeductions({ moves: 17, optimalMoves: 16 })).toBe(1);
  expect(moveStarDeductions({ moves: 20, optimalMoves: 16 })).toBe(1);
  expect(moveStarDeductions({ moves: 21, optimalMoves: 16 })).toBe(2);
  expect(moveStarDeductions({ moves: 80, optimalMoves: 16 })).toBe(2);

  expect(solveStars(0, false, { moves: 16, optimalMoves: 16 })).toBe(3);
  expect(solveStars(0, false, { moves: 18, optimalMoves: 16 })).toBe(2);
  expect(solveStars(0, false, { moves: 30, optimalMoves: 16 })).toBe(1);
  expect(solveStars(1, false, { moves: 16, optimalMoves: 16 })).toBe(2);
  expect(solveStars(1, false, { moves: 18, optimalMoves: 16 })).toBe(1);
  expect(solveStars(2, false, { moves: 16, optimalMoves: 16 })).toBe(1);
});

test('puzzles without a move target keep hint-based and replay-based star ratings', () => {
  expect(solveStars(0)).toBe(3);
  expect(solveStars(1)).toBe(2);
  expect(solveStars(2)).toBe(1);
  expect(solveStars(0, true)).toBe(2);
  expect(solveStars(0, false, null)).toBe(3);
});

async function runPacedAttempt(
  f: Parameters<Parameters<typeof withContentFixture>[0]>[0],
  catalog: ReturnType<typeof createPuzzleContentCatalog>,
  attemptId: string,
  actions: readonly string[]
) {
  let parentId = `${attemptId}-0`;
  await f.db.transaction((tx) =>
    startPuzzleAttemptMutation(catalog).run(
      { tx, env: f.env },
      {
        attemptId,
        positionId: parentId,
        revisionId: 'rev-1',
        packRevisionId: null,
      }
    )
  );
  for (const [index, action] of actions.entries()) {
    const positionId = `${attemptId}-${index + 1}`;
    await f.db.transaction((tx) =>
      changePuzzleAttemptMutation(catalog).run(
        { tx, env: f.env },
        {
          attemptId,
          parentId,
          positionId,
          command: { kind: 'play', action },
        }
      )
    );
    parentId = positionId;
  }
  const library = await readAttemptLibrary(f.db);
  const completion = library.completions.find(
    (entry) => entry.puzzle_revision_id === 'rev-1'
  );
  return completion ? savedStars(completion.statistics) : undefined;
}

test('completion persistence scores move-targeted solves by move optimality and keeps best stars', async () => {
  const catalog = createPuzzleContentCatalog([
    { id: 'paced', puzzleContent: createPacedPileContent() },
  ]);

  await withContentFixture(async (f) => {
    await f.db.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO puzzle_content_documents
        (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status, deleted_at)
        VALUES ('doc-1', 'bundled', 'paced', 'puzzle', NULL, 'rev-1', 1, 'published', NULL)`);
      await tx.run(sql`INSERT INTO puzzle_content_revisions
        (id, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version, deleted_at)
        VALUES ('rev-1', 'doc-1', 'bundled', 'paced', 'puzzle', 1, 'Six stones', '', 'Easy', 'paced:6:white', 1, NULL)`);
    });

    const sixMoves = ['take1', 'take1', 'take1', 'take1', 'take1', 'take1'];
    const fiveMoves = ['take2', 'take1', 'take1', 'take1', 'take1'];
    const threeMoves = ['take2', 'take2', 'take2'];

    expect(await runPacedAttempt(f, catalog, 'excessive', sixMoves)).toBe(1);
    expect(await runPacedAttempt(f, catalog, 'close', fiveMoves)).toBe(2);
    expect(await runPacedAttempt(f, catalog, 'optimal', threeMoves)).toBe(3);
    expect(await runPacedAttempt(f, catalog, 'repeat-slow', sixMoves)).toBe(3);
  });
});
