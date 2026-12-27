import { grantOperatorPermissions } from '@product/observatory-actions-harness/operator-access-actions';
import {
  closePersonApp,
  openPersonApp,
  openUserObservatory,
} from '@product/observatory-actions-harness/user-observatory-actions';
import {
  LIVE_HEARTBEAT_MS,
  LIVE_ONLINE_WINDOW_MS,
} from '@product/observatory-shared/live-reporting';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogleAsAccount } from '@product/test-world-harness/auth-actions';

const ALICE_LIST = 'alice';
const ALICE_WATCH = 'alice:tablet';
const SETTLE_OFFLINE_MS = LIVE_ONLINE_WINDOW_MS + 5_000;
const SETTLE_RETURN_MS = LIVE_HEARTBEAT_MS + 5_000;

function deviceOf(who: string): string {
  return who.toLowerCase();
}

export const givenUserObservatory = scenarioAction({
  name: 'givenUserObservatory',
  act: async (s) => {
    await Promise.resolve(openPersonApp.act(s, 'bob'));
    await Promise.resolve(openPersonApp.act(s, ALICE_LIST));
    await Promise.resolve(
      grantOperatorPermissions.act(s, ALICE_LIST, [
        PERMISSION.observatoryView,
        PERMISSION.observatoryWatch,
      ])
    );
    await Promise.resolve(
      signInWithGoogleAsAccount.act(s, ALICE_WATCH, ALICE_LIST)
    );
    await Promise.resolve(openUserObservatory.act(s, ALICE_LIST));
  },
});

export const reopenLiveApp = scenarioAction({
  name: 'reopenLiveApp',
  act: async (s, who: string) => {
    await Promise.resolve(openPersonApp.act(s, deviceOf(who)));
  },
});

export const loseLiveConnection = scenarioAction({
  name: 'loseLiveConnection',
  act: async (s, who: string) => {
    const device = deviceOf(who);
    if (s.actors.has(device)) await Promise.resolve(partition.act(s, device));
    await s.session.advanceTime(SETTLE_OFFLINE_MS);
    await s.session.waitForIdle();
  },
});

export const restoreLiveConnection = scenarioAction({
  name: 'restoreLiveConnection',
  act: async (s, who: string) => {
    const device = deviceOf(who);
    if (s.actors.has(device))
      await Promise.resolve(restoreActorConnection.act(s, device));
    await s.session.advanceTime(SETTLE_RETURN_MS);
    await s.session.waitForIdle();
  },
});

export const setAliceLiveConnection = scenarioAction({
  name: 'setAliceLiveConnection',
  act: async (s, online: boolean) => {
    for (const device of [ALICE_LIST, ALICE_WATCH])
      await Promise.resolve(
        online
          ? restoreActorConnection.act(s, device)
          : partition.act(s, device)
      );
    await s.session.waitForIdle();
  },
});

export const closeLiveApp = scenarioAction({
  name: 'closeLiveApp',
  act: async (s, who: string) => {
    await Promise.resolve(closePersonApp.act(s, deviceOf(who)));
  },
});
