import { expect, test } from 'bun:test';
import { pickGame } from '@product/game-session-harness/game-navigation';
import { restartApp } from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import {
  returnToOwnSpace,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { openConformanceHarness } from './conformance-world';

test('resetting course progress from course settings clears saved completions and survives restart', async () => {
  await using s = await openConformanceHarness();
  const actor = 'alice';
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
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

  await ui.get('practice-settings').tap();
  await ui.get('practice-settings-surface').wait('visible');
  await ui.get('practice-reset-progress').tap();
  await ui.get('practice-reset-confirm').tap();
  await ui.get('practice-reset-dismiss').tap();
  await ui.get('practice-continue').expect.text('Start course');
  expect(await ui.get('practice-lesson-3').attribute('data-state')).not.toBe(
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
  await reopened.get('practice-continue').expect.text('Start course');
  expect(
    await reopened.get('practice-lesson-3').attribute('data-state')
  ).not.toBe('done');
}, 120_000);
