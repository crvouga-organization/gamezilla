import { partition, restoreActorConnection } from '@libs/harness-ts/actions';
import { scenarioAction } from '@libs/harness-ts/actor-ui';
import { signInWithGoogleAsAccount } from '@libs/harness-ts/auth-actions';
import { grantOperatorPermissions } from '@libs/observatory-actions-harness-ts/operator-access-actions';
import {
  closePersonApp,
  openPersonApp,
  openUserObservatory,
} from '@libs/observatory-actions-harness-ts/user-observatory-actions';
import {
  LIVE_HEARTBEAT_MS,
  LIVE_ONLINE_WINDOW_MS,
} from '@libs/observatory-shared-ts/live-session';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';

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
