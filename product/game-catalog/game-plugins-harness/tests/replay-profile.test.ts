import { test } from 'bun:test';
import { Handles } from '@product/test-ids-shared/handles';
import {
  claimActorUsername,
  signInWithGoogle,
} from '@product/test-world-harness/auth-actions';
import { actorUsername } from '@product/test-world-harness/run-scope';
import { openConformanceHarness } from './conformance-world';
import { openReplay } from './open-replay';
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
      ctx: {
        packageName: '@product/game-plugins-harness',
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
    const ui = await openReplay(s, viewer);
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
