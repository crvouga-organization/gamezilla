import { expect, test } from 'bun:test';
import type { HeldPush, PushPort } from '@platform/device-shared/push';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { setupFriendRequest } from '@product/friends-harness/setup-friend-request';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { NOTIFICATIONS_HARNESS_SLICE } from '@product/notifications-harness/notifications-harness-slice';
import { createNotificationsServer } from '@product/notifications-server/sub-server';
import { Handles } from '@product/test-ids-shared/handles';
import { letTimePass, restartApp } from '@product/test-world-harness/actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import {
  type OpenHarness,
  openHarness,
} from '@product/test-world-harness/open-harness';
import { actorUsername } from '@product/test-world-harness/run-scope';
import { openSettings } from '@product/test-world-harness/shell-actions';
import { friendsSystem } from './open-friends-harness';

const SERVER_KEY = `B${'A'.repeat(86)}`;
const MINUTE_MS = 60_000;

const usernameOf = async (s: ProductHarness, actorId: string) =>
  actorUsername(s, actorId);

type Phone = {
  held: HeldPush | null;
  granted: boolean;
  given: number;
  opened: Set<(path: string) => void>;
};

function browserOn(id: string, phone: Phone): PushPort {
  return {
    needsInstall: false,
    consent: () => (phone.granted ? 'granted' : 'default'),
    askConsent: async () => {
      phone.granted = true;
      return 'granted';
    },
    held: async () => phone.held,
    take: async (serverKey) => {
      phone.held ??= {
        endpoint: `https://fcm.googleapis.com/fcm/send/${id}/${++phone.given}`,
        messageKey: SERVER_KEY,
        messageSecret: 'A'.repeat(22),
        serverKey,
      };
      return phone.held;
    },
    release: async () => {
      phone.held = null;
    },
    onOpened: (listener) => {
      phone.opened.add(listener);
      return () => phone.opened.delete(listener);
    },
  };
}

function pretendPhones() {
  const phones = new Map<string, Phone>();
  const dead = new Set<string | undefined>();
  const received: { readonly phone: string; readonly text: unknown }[] = [];
  const phoneOf = (id: string) => {
    const phone = phones.get(id) ?? {
      held: null,
      granted: false,
      given: 0,
      opened: new Set(),
    };
    phones.set(id, phone);
    return phone;
  };
  const push = {
    sender: {
      serverKey: async () => SERVER_KEY,
      send: async ({ to, text }) => {
        if (dead.has(to.endpoint)) return 'gone';
        received.push({
          phone: to.endpoint.split('/').at(-2) ?? '',
          text: JSON.parse(text),
        });
        return 'sent';
      },
    },
    moderation: shippedModerationRules().current,
  } satisfies Parameters<typeof createNotificationsServer>[0];
  return {
    system: friendsSystem({
      ...NOTIFICATIONS_HARNESS_SLICE,
      pushOn: (id) => browserOn(id, phoneOf(id)),
      server: () => createNotificationsServer(push),
    }),
    received,
    addressOf: (id: string) => phoneOf(id).held?.endpoint,
    giveUpAddressOf: (id: string) => {
      dead.add(phoneOf(id).held?.endpoint);
    },
    tap: (id: string, path: string) => {
      for (const listener of phoneOf(id).opened) listener(path);
    },
  };
}

const flipPush = scenarioAction({
  name: 'flipPush',
  act: async (s, actorId: string, row: string) => {
    const ui = await actorUi(s, actorId);
    await ui.get(`${row}-switch`).tap();
  },
});

const tapPush = scenarioAction({
  name: 'tapPush',
  act: (_s, tap: () => void) => {
    tap();
  },
});

const delayPhoneStorage = scenarioAction({
  name: 'delayPhoneStorage',
  act: (s, actorId: string, delayMs: number) =>
    s.harness.setDeviceDataDelay(actorId, delayMs),
});

async function untilPushIs(
  s: OpenHarness,
  actorId: string,
  row: string,
  state: 'off' | 'on'
): Promise<void> {
  await s.until(async (h) => {
    const ui = await actorUi(h, actorId);
    const device = ui.get(row);
    if (!(await device.isVisible())) return false;
    return (await device.attribute('data-state')) === state;
  });
}

async function openWithPushOn(s: OpenHarness, actorId: string) {
  const row = Handles.notifyDeviceInSettings;
  await s.apply(signInWithGoogle, actorId);
  await s.apply(openSettings, actorId);
  await untilPushIs(s, actorId, row, 'off');
  await s.apply(flipPush, actorId, row);
  await untilPushIs(s, actorId, row, 'on');
}

async function openSettingsAgain(
  s: OpenHarness,
  actorId: string,
  state: 'off' | 'on'
) {
  await s.apply(restartApp, actorId);
  await s.apply(openSettings, actorId);
  await untilPushIs(s, actorId, Handles.notifyDeviceInSettings, state);
  const { env } = await s.read(({ harness }) => harness.spawnClient(actorId));
  expect(env.serverDemand?.needsLiveSocket()).toBe(false);
}

const runBackgroundRound = scenarioAction({
  name: 'runBackgroundRound',
  act: async (s) => {
    const { clock, createId } = s.session.ports;
    await drainOutbox({
      db: s.harness.serverSql.sqlClient,
      clock: { now: () => Math.floor(clock.now()) },
      createId,
      registry: s.harness.outboxConsumers(),
    });
  },
});

async function deliverAfterMinute(s: OpenHarness) {
  await s.apply(letTimePass, MINUTE_MS);
  await s.apply(runBackgroundRound);
  await s.apply(runBackgroundRound);
}

test('a friend request reaches a phone while the app is closed, and tapping it opens who sent it', async () => {
  const phones = pretendPhones();
  await using s = await openHarness(phones.system);
  await openWithPushOn(s, 'bob');

  await setupFriendRequest(s, 'alice', 'bob');
  await s.apply(runBackgroundRound);
  expect(phones.received).toEqual([]);
  await deliverAfterMinute(s);
  const alice = await s.read(signedInAccountOf, 'alice');
  const path = `/profile/user/${String(alice)}`;
  expect(phones.received).toEqual([
    {
      phone: 'bob',
      text: {
        id: expect.any(String),
        title: `@${await s.read(usernameOf, 'alice')} sent you a friend request`,
        body: '',
        path,
        always: false,
      },
    },
  ]);

  await s.apply(tapPush, () => phones.tap('bob', path));
  await s.until(
    async (h) => (await h.actors.get('bob')?.currentPath()) === path
  );
  await openSettingsAgain(s, 'bob', 'on');
  expect(phones.addressOf('bob')).toEndWith('/bob/1');
});

async function checkRenewalAndOptOut(delayMs: number) {
  const phones = pretendPhones();
  await using s = await openHarness(phones.system);
  await openWithPushOn(s, 'bob');
  phones.giveUpAddressOf('bob');
  await setupFriendRequest(s, 'alice', 'bob');
  await deliverAfterMinute(s);
  expect(phones.received).toEqual([]);

  await s.apply(delayPhoneStorage, 'bob', delayMs);
  await openSettingsAgain(s, 'bob', 'on');
  expect(phones.addressOf('bob')).toEndWith('/bob/2');

  await s.apply(flipPush, 'bob', Handles.notifyDeviceInSettings);
  await openSettingsAgain(s, 'bob', 'off');
  await s.apply(letTimePass, MINUTE_MS);
  await untilPushIs(s, 'bob', Handles.notifyDeviceInSettings, 'off');
  expect(phones.addressOf('bob')).toBeUndefined();
}

test.each([0, 15])(
  'a phone gets another address when its push service gave the old one up, and none once it is turned off (%i ms storage delay)',
  checkRenewalAndOptOut
);
