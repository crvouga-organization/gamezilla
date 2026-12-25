import { test } from 'bun:test';
import {
  givenGameSpace,
  openFindingAnOpponent,
} from '@product/game-matchmaking-harness/opponent-seeking';
import {
  givenStartedMatchedGames,
  startOfToday,
} from '@product/game-matchmaking-harness/started-matched-games';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';

const actor = 'alice';

test.each([
  {
    person: 'a guest',
    signedIn: false,
    started: 8,
    offered: 'Sign in',
    leadsTo: Handles.authMethodGoogle,
  },
  {
    person: 'a free account',
    signedIn: true,
    started: 13,
    offered: 'See plans',
    leadsTo: Handles.billingScreen,
  },
])(
  'near the daily limit $person is offered "$offered"',
  async ({ signedIn, started, offered, leadsTo }) => {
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
    await ui
      .get('multiplayer-games-left')
      .expect.text('2 free games left today', { exact: false });
    const wayOn = ui.get('multiplayer-games-left-action');
    await wayOn.expect.text(offered);
    await wayOn.tap();
    await ui.get(leadsTo).expect.visible();
  },
  60_000
);
