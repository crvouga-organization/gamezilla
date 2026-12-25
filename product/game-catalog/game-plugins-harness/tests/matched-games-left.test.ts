import { test } from 'bun:test';
import {
  givenGameSpace,
  openFindingAnOpponent,
} from '@libs/game-matchmaking-harness-ts/opponent-seeking';
import {
  givenStartedMatchedGames,
  startOfToday,
} from '@libs/game-matchmaking-harness-ts/started-matched-games';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { Handles } from '@libs/test-ids-shared-ts/handles';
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
