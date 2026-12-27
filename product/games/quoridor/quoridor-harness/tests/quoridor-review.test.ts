import { expect, test } from 'bun:test';
import {
  establishQuoridor,
  moveQuoridorPawn,
  quoridorView,
} from '@product/quoridor-harness/quoridor-actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { openHarness } from './open-quoridor-harness';

const checkReviewEnd = scenarioAction({
  name: 'checkReviewEnd',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    await ui.get('board-moves').tap();
    await ui.get('game-session-all-moves').tap();
    await ui.get('game-session-review-first').tap();
    const destination = ui.get('game-session-board-action-e3');
    const end = ui.get('game-session-review-live');
    await end.wait('enabled');
    await end.tap();
    const back = ui.get('game-session-back-to-live');
    await back.wait('visible');
    expect(await destination.attribute('aria-disabled')).toBe('true');
    expect(
      await ui.get('game-session-board-action-e2').attribute('data-identity')
    ).toBe('one');
    const coordinates = ui.get('game-session-board-coordinates');
    expect(await coordinates.attribute('disabled')).not.toBeNull();
    await back.tap();
    await destination.wait('enabled');
    expect(await coordinates.attribute('disabled')).toBeNull();
    expect(await destination.attribute('aria-disabled')).toBe('false');
  },
});

test('End keeps the latest position read-only until Back to live', async () => {
  await using s = await openHarness({ seed: 1 });
  await s.apply(establishQuoridor, {
    first: 'alice',
    second: 'bob',
    moves: ['e2', 'e8'],
  });
  await s.apply(checkReviewEnd, 'alice');
  await s.apply(moveQuoridorPawn, 'alice', 'e3');
  expect((await s.read(quoridorView)).game.actions).toEqual(['e2', 'e8', 'e3']);
}, 60_000);
