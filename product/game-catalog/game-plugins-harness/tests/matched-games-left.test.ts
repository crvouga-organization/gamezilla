import { test } from 'bun:test';
import {
  givenGameSpace,
  openFindingAnOpponent,
} from '@product/game-matchmaking-harness/opponent-seeking';
import {
  givenStartedMatchedGames,
  startOfToday,
} from '@product/game-matchmaking-harness/started-matched-games';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { configureUsageLimits } from '@product/test-world-harness/usage-policy';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';

const actor = 'alice';

test.each([
  { person: 'a guest', signedIn: false, started: 8 },
  { person: 'an account without a subscription', signedIn: true, started: 13 },
])(
  'only a configured limit shows a usage link for $person',
  async ({ signedIn, started }) => {
    const chess = turnConformanceGameOf({ id: 'chess' }, 'matched games left');
    await using s = await openConformanceHarness();
    if (signedIn) await s.apply(signInWithGoogle, actor);
    await s.apply(givenGameSpace, actor);
    await s.apply(givenStartedMatchedGames, actor, {
      count: started,
      fen: chess.shared.registration.rules.initial(),
      atMs: await s.read(startOfToday),
    });
    await s.apply(openFindingAnOpponent, actor, 'chess');
    const ui = await s.read(actorUi, actor);
    await ui.get('multiplayer-games-left').expect.hidden();
    await s.apply(configureUsageLimits, actor, {
      matchedGames: { guest: 10, account: 15 },
    });
    await ui
      .get('multiplayer-games-left')
      .expect.text('2 matched games left today', { exact: false });
    const wayOn = ui.get('multiplayer-games-left-action');
    await wayOn.expect.text('View usage');
    await wayOn.tap();
    await ui.get('usage-matched-games').expect.visible();
  },
  60_000
);
