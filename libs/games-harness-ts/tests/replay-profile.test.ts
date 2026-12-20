import { test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { openGameHistoryRecord } from '@libs/game-session-harness-ts/game-history-review';
import { actorUi } from '@libs/harness-ts/actor-ui';
import {
  claimActorUsername,
  signInWithGoogle,
} from '@libs/harness-ts/auth-actions';
import { bringToFront } from '@libs/harness-ts/observations';
import { actorUsername } from '@libs/harness-ts/run-scope';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { openConformanceHarness } from './conformance-world';
import { finishedAt } from './steps/matched-game';

test('each player can open only their opponent’s profile from a finished match replay', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  for (const actor of ['alice', 'bob']) {
    await s.apply(signInWithGoogle, actor);
    await s.apply(claimActorUsername, actor);
  }
  await finishedAt(
    {
      s,
      memo: new Map(),
      calls: [],
      ctx: {
        packageName: '@libs/games-harness-ts',
        featureUri: 'replay-profile',
        featureName: 'Matched game history',
        scenarioName: 'Open an opponent profile from replay',
        scenarioLine: 0,
        tags: [],
        testId: 'replay-profile',
        variant: { id: 'chess', label: 'Chess' },
      },
    },
    'alice',
    'bob',
    '5+0'
  );

  for (const [viewer, opponent, ownSide, otherSide] of [
    ['alice', 'bob', 'white', 'black'],
    ['bob', 'alice', 'black', 'white'],
  ] as const) {
    await s.read(bringToFront, viewer);
    await s.apply(openGameHistory, viewer);
    await s.apply(openGameHistoryRecord, viewer);
    const ui = await s.read(actorUi, viewer);
    if (await ui.get('companion-review-report').isVisible())
      await ui.key('escape');
    await ui.get('game-session-commands').tap();
    const profile = ui.get(`game-history-profile-${otherSide}`);
    await profile.expect.visible({
      description: `${viewer} can open ${opponent}’s profile from replay`,
    });
    await ui.get(`game-history-profile-${ownSide}`).expect.hidden({
      description: `${viewer} has no shortcut to their own profile`,
    });
    await profile.tap();
    const username = await s.read(actorUsername, opponent);
    await ui.get(Handles.friendUserUsername).expect.text(`@${username}`);
  }
}, 120_000);
