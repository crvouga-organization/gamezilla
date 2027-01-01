import { expect, test } from 'bun:test';
import { openGameHistory } from '@product/game-session-harness/game-history-actions';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-session-history';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import {
  playedRulesOf,
  publicPosition,
} from '@product/game-session-harness/played-rules';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { openReplayRecord } from './open-replay';
import { finishedAt } from './steps/matched-game';

test('saving and removing a finished game affects only the player who saved it', async () => {
  await using s = await openConformanceHarness();
  const game = turnConformanceGameOf({ id: 'connect-four' }, 'game bookmark');
  const history = game.fixtures.firstSideVictory;
  const final = publicPosition(
    playedRulesOf(game).replay(history, history.length)
  );
  await s.apply(establishGameSession, game.shared.id, { history });
  await checkBookmarks(s, final);
}, 120_000);

test('a completed match can be recovered from saved games and removed', async () => {
  await using s = await openConformanceHarness();
  const game = turnConformanceGameOf(
    { id: 'connect-four' },
    'matched bookmark'
  );
  await finishedAt(
    {
      s,
      memo: new Map(),
      ctx: {
        packageName: '@product/game-plugins-harness',
        featureUri: 'game-bookmark',
        featureName: 'Saved games',
        scenarioName: 'Save a matched game',
        scenarioLine: 0,
        tags: [],
        testId: 'matched-bookmark',
        variant: { id: game.shared.id, label: game.label },
      },
    },
    'alice',
    'bob',
    '5+0'
  );
  const pliesBeforeResignation = 2;
  const final = publicPosition(
    playedRulesOf(game).replay(
      game.fixtures.firstSideVictory,
      pliesBeforeResignation
    )
  );
  await checkBookmarks(s, final);
}, 120_000);

async function checkBookmarks(s: OpenHarness, final: string) {
  await s.read(bringToFront, 'alice');
  await s.apply(openGameHistory, 'alice');
  const alice = await s.read(actorUi, 'alice');
  const bookmark = alice.get('game-history-bookmark');
  const back = alice.get('game-history-review-back-to-list');
  const openReplayMenu = async () => {
    await openReplayRecord(s, 'alice');
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(final);
    await alice.get('game-session-commands').tap();
  };

  await openReplayMenu();
  await bookmark.expect.text('Save game');
  await bookmark.tap();
  await bookmark.expect.text('Remove from saved');
  await back.tap();
  await alice.get('game-history-saved').tap();
  await alice.get('game-history-record').expect.text('Saved', { exact: false });

  await s.read(bringToFront, 'bob');
  await s.apply(openGameHistory, 'bob');
  const bob = await s.read(actorUi, 'bob');
  await bob.get('game-history-record').expect.visible();
  expect(await bob.get('game-history-record').text()).not.toContain('Saved');
  await bob.get('game-history-saved').tap();
  await bob.get('game-history-saved-empty').expect.visible();
  await bob.get('game-history-record').expect.hidden();

  await s.read(bringToFront, 'alice');
  await openReplayMenu();
  await back.expect.text('Saved games');
  await bookmark.expect.text('Remove from saved');
  await bookmark.tap();
  await bookmark.expect.text('Save game');
  await back.tap();
  await alice.get('game-history-saved-empty').expect.visible();
  await alice.get('game-history-record').expect.hidden();
  await alice.get('game-history-saved').tap();
  await alice.get('game-history-record').expect.visible();
  expect(await alice.get('game-history-record').text()).not.toContain('Saved');
}
