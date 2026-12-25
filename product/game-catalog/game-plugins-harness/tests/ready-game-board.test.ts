import { expect, test } from 'bun:test';
import { agreeToRematch } from '@product/game-session-harness/game-session-controls';
import {
  establishGameSession,
  joinGameSessions,
  returnToGameSessions,
} from '@product/game-session-harness/game-session-lineup';
import { configureGameSessionChoice } from '@product/game-session-harness/game-session-ui';
import { QUORIDOR_HARNESS_GAME } from '@product/quoridor-harness/quoridor-harness-game';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { restartApp } from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  bringToFront,
  visible,
} from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openConformanceHarness } from './conformance-world';

const game = QUORIDOR_HARNESS_GAME.shared.id;

async function expectBoard(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  for (const id of [
    'game-session-board',
    'game-session-white',
    'game-session-black',
  ]) {
    expect(await s.read(visible, actor, [id])).toBe(true);
  }
  const activeSeat = await s.read(async (world) => {
    const ui = await actorUi(world, actor);
    return ui.get('game-session-white').attribute('data-active');
  });
  expect(activeSeat).toBe('true');
  expect(await s.read(visible, actor, ['game-session-versus'])).toBe(false);
}

// regression: ready-game-board-covered
test.each(['bot', 'bob'])(
  'Classic Quoridor opens directly on the first turn against %s',
  async (second) => {
    await using s = await openConformanceHarness();
    await s.apply(establishGameSession, game, { second, active: false });
    await s.apply(configureGameSessionChoice, 'alice', { operation: 'start' });
    await expectBoard(s, 'alice');
    if (second === 'bob') await expectBoard(s, second);
  },
  60_000
);

test('a late join, a return and an agreed rematch each open the current board', async () => {
  await using s = await openConformanceHarness();
  await s.apply(establishGameSession, game, {});
  await s.apply(joinGameSessions, game, 'alice', 'carol');
  await expectBoard(s, 'carol');
  const link = await s.read(readSpaceLink, 'alice');
  if (link === null) throw new Error('Alice has no space link');
  await s.apply(restartApp, 'bob');
  await s.apply(returnToGameSessions, game, 'bob', link);
  await expectBoard(s, 'bob');

  await s.apply(configureGameSessionChoice, 'alice', { operation: 'resign' });
  await s.until((world) => visible(world, 'alice', ['game-session-rematch']), {
    pred: (shown) => shown,
  });
  await s.apply(agreeToRematch, 'alice', 'bob');
  await expectBoard(s, 'bob');
}, 60_000);
