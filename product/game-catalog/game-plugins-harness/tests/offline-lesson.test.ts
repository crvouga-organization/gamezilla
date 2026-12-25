import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { pickGame } from '@product/game-session-harness/game-navigation';
import {
  returnToOwnSpace,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import {
  restartApp,
  restoreNetwork,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import { actorLocalSql } from '@product/test-world-harness/identity';
import {
  cutConnection,
  otherDevice,
} from '@product/test-world-harness/platform';
import { openConformanceHarness } from './conformance-world';

test('a lesson finished without a network survives restart and reaches another device after repeated reconnect', async () => {
  await using s = await openConformanceHarness();
  const actor = 'alice';
  const other = otherDevice(actor);
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await cutConnection({ s }, actor);
  await s.apply(pickGame, actor, 'chess');
  const ui = await s.read(actorUi, actor);
  await ui.get('game-choice-how-to-play').tap();
  await ui.get('practice-lesson-3').tap();
  await ui.get('practice-board-square-g1').expect.visible();
  await ui.get('practice-board-square-g1').key('enter');
  await ui.get('practice-board-square-f3').key('enter');
  await ui.get('practice-syllabus').tap();
  expect(await ui.get('practice-lesson-3').attribute('data-state')).toBe(
    'done'
  );
  await s.apply(restartApp, actor);
  await s.apply(returnToOwnSpace, actor);
  const reopened = await s.read(actorUi, actor);
  await s.advanceTime(1000);
  if (await reopened.get(Handles.gameMenu('chess')).isVisible())
    await reopened.get(Handles.gameMenu('chess')).tap();
  await s.advanceTime(500);
  if (!(await reopened.get('practice-lesson-3').isVisible()))
    await reopened.get('game-choice-how-to-play').tap();
  expect(await reopened.get('practice-lesson-3').attribute('data-state')).toBe(
    'done'
  );
  await s.apply(restoreNetwork);
  await s.advanceTime(5000);
  await cutConnection({ s }, actor);
  await s.apply(restoreNetwork);
  await s.apply(signInWithGoogleAsAccount, other, actor);
  const rows = await s.until(
    async (world) => {
      const db = actorLocalSql(world, other);
      if (!db) return [];
      return db.query(
        sql<{
          lesson_id: string;
        }>`SELECT lesson_id FROM game_lesson_completions WHERE game_id = 'chess' AND deleted_at IS NULL`
      );
    },
    { maxMs: 30000, pred: (saved) => saved.length > 0 }
  );
  expect(rows.map((row) => row.lesson_id)).toEqual(['develop-a-knight']);
}, 120_000);
