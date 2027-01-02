import { expect, test } from 'bun:test';
import { CONNECT_FOUR_PLAYABLE } from '@product/connect-four-harness/connect-four-playable';
import { decodeConnectFour } from '@product/connect-four-shared/connect-four';
import { connectFourRules } from '@product/connect-four-shared/connect-four-rules';
import {
  goBackInGame,
  openSpaceMode,
} from '@product/game-session-harness/game-navigation';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@product/game-session-harness/game-session-history';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { leaveToGameChoice } from '@product/game-session-harness/space-game-choice';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { spaceModeTile } from '@product/test-world-harness/game-tiles';
import { openHarness } from './open-connect-four-harness';

test('Connect Four practice returns to the game menu or the selected replay move', async () => {
  await using s = await openHarness({ seed: 1 });
  const history = CONNECT_FOUR_PLAYABLE.fixtures.firstSideVictory;
  await s.apply(establishGameSession, 'connect-four', { history });
  await s.apply(leaveToGameChoice, 'alice', 'connect-four');
  const ui = await s.read(actorUi, 'alice');
  const choice = ui.get(spaceModeTile('study'));
  const exit = ui.get('rematch-exit');
  const board = ui.get('rematch-board');
  await s.apply(openSpaceMode, 'alice', 'study', 'connect-four');
  await board.expect.visible();
  await ui.get('rematch-board-column-4').tap();
  await s.advanceTime(600);
  expect(await board.attribute('data-cells')).toContain('2');
  expect(await exit.text()).toBe('Done');
  await exit.tap();
  await choice.expect.visible();
  await choice.tap();
  await board.expect.visible();
  await s.apply(goBackInGame, 'alice');
  await choice.expect.visible();

  await s.apply(openSpaceMode, 'alice', 'history', 'connect-four');
  await s.apply(openGameHistoryRecord, 'alice');
  const practiceFromHistory = async (ply: number) => {
    const selected = connectFourRules.replay(history, ply);
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(selected);
    await ui.get('game-session-commands').tap();
    await ui.get('game-history-practice').tap();
    await exit.expect.text('Replay');
    const cells = JSON.stringify(decodeConnectFour(selected).board);
    expect(await board.attribute('data-cells')).toBe(cells);
    await ui.get('rematch-board-column-4').tap();
    expect(await board.attribute('data-cells')).not.toBe(cells);
    return selected;
  };
  await ui.get('game-history-review-back').tap();
  const selected = await practiceFromHistory(history.length - 1);
  await exit.tap();
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(selected);

  await ui.get('game-history-review-first').tap();
  const initial = await practiceFromHistory(0);
  await s.apply(goBackInGame, 'alice');
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(initial);
}, 120_000);
