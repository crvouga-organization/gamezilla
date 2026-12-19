import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import {
  playedRulesOf,
  publicPosition,
} from '@libs/game-session-harness-ts/played-rules';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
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
      calls: [],
      ctx: {
        packageName: '@libs/games-harness-ts',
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
    await s.apply(openGameHistoryRecord, 'alice');
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(final);
    if (await alice.get('companion-review-report').isVisible())
      await alice.key('escape');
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
