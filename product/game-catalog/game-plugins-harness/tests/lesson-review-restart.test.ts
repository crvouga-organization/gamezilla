import { expect, test } from 'bun:test';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { pickGame } from '@product/game-session-harness/game-navigation';
import {
  returnToOwnSpace,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { restartApp } from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openConformanceHarness } from './conformance-world';

async function finishLesson(ui: Driver) {
  await ui.get('practice-board-column-4').tap();
  await ui.get('practice-board-column-7').tap();
  await ui.get('practice-board-column-7').tap();
  await ui.get('practice-next').expect.visible();
  await ui.get('practice-syllabus').tap();
}

test('a signed-in player can finish a hinted skill check unaided from the review queue after restart', async () => {
  await using s = await openConformanceHarness();
  const actor = 'alice';
  const game = 'connect-four';
  const lesson = 'practice-lesson-9';
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await s.apply(pickGame, actor, game);
  const ui = await s.read(actorUi, actor);
  await ui.get('game-choice-how-to-play').tap();
  await ui.get(lesson).tap();
  await ui.get('practice-hint').tap();
  await finishLesson(ui);
  await ui.get(lesson).expect.text('Review again', { exact: false });
  await ui.get('practice-review').expect.visible();
  await ui.get('practice-find').tap();
  await ui.get('practice-search').input('Disc');
  await ui.get(lesson).expect.hidden();

  await s.apply(restartApp, actor);
  await s.apply(returnToOwnSpace, actor);
  const reopened = await s.read(actorUi, actor);
  await s.advanceTime(1000);
  if (await reopened.get(Handles.gameMenu(game)).isVisible())
    await reopened.get(Handles.gameMenu(game)).tap();
  await s.advanceTime(500);
  if (!(await reopened.get(lesson).isVisible()))
    await reopened.get('game-choice-how-to-play').tap();
  await reopened.get(lesson).expect.text('Review again', { exact: false });
  await reopened.get('practice-find').tap();
  await reopened.get('practice-search').input('Edge');
  await reopened.get('practice-lesson-1').expect.hidden();
  await reopened.get(lesson).expect.text('Review again', { exact: false });
  await reopened.get('practice-review').tap();
  await reopened.get('practice-hint').expect.visible();
  await finishLesson(reopened);
  await reopened.get(lesson).expect.text('Solved unaided', { exact: false });
  expect(await reopened.get('practice-review').isVisible()).toBe(false);
}, 120_000);
