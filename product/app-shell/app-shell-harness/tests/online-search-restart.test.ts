import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { waitingSearchCount } from '@product/game-matchmaking-harness/multiplayer-reads';
import { openSpacesTab } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import {
  restartApp,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import {
  openAccount,
  openSettings,
} from '@product/test-world-harness/shell-actions';
import {
  loseActivationReply,
  observePhone,
  pairWithBob,
  prepareBob,
  serverSearch,
} from './online-search-admission-helpers';
import { fresh } from './quick-match-helpers';

test.each([
  ['Account', 'guest', Handles.accountSignIn],
  ['Settings', 'guest', Handles.settingsSound],
  ['Account', 'signed-in player', Handles.accountSignOut],
] as const)(
  'restarting offline on %s as a %s withdraws the unconfirmed search on reconnect',
  async (route, player, control) => {
    await using s = await fresh();
    if (player === 'signed-in player') await s.apply(signInWithGoogle, 'alice');
    await prepareBob(s);
    using phone = await observePhone(s);
    const committed = await loseActivationReply(s, phone);
    const id = committed.search_id;

    await s.apply(openSpacesTab, 'alice');
    await s.apply(route === 'Account' ? openAccount : openSettings, 'alice');
    await s.apply(restartApp, 'alice');
    const ui = await s.read(actorUi, 'alice');
    await ui.get(control).expect.visible();
    expect(await s.read(serverSearch, id)).toEqual(committed);

    await s.apply(restoreActorConnection, 'alice');
    await s.advanceTime(4000);
    const stopped = await s.read(serverSearch, id);
    expect(stopped.standing).toBe('ended');
    expect(present(stopped.ended_at, 'the withdrawal')).toBeLessThan(
      committed.lease_until_ms
    );
    expect(stopped.lease_until_ms).toBe(committed.lease_until_ms);
    expect(await s.read(waitingSearchCount)).toBe(0);
    expect(await s.read((world) => world.harness.clock.now())).toBeLessThan(
      committed.lease_until_ms
    );
    expect(await pairWithBob(s)).toHaveLength(0);
    expect(await s.read(waitingSearchCount)).toBe(1);
    phone.expectRecovery(id);
    expect(phone.stops).toHaveLength(1);
    await ui.get(control).expect.visible();
    await ui.get('multiplayer-waiting').expect.hidden();
  },
  120_000
);
