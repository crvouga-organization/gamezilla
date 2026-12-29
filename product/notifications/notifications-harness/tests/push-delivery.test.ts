import { describe, expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import {
  browserAddress,
  type Delivery,
  inPushWorld,
  MINUTE_MS,
  type PushWorld,
  reached,
} from './push-world';

const HOUR_MS = 60 * MINUTE_MS;

async function withPhone(world: PushWorld, person = 'bob') {
  const phone = await world.on(person, `${person}-phone`);
  await phone.turnOn();
  return phone;
}

const titles = ({ pushes }: Delivery) =>
  pushes.map((push) => push.message.title);

const yourTurnOn = (browser: string) => ({
  about: 'games:turn:game-1:bob',
  urgent: false,
  keptForMs: 24 * HOUR_MS - MINUTE_MS,
  browser,
  message: {
    id: 'games:turn:game-1:bob',
    title: "It's your turn in your daily game against @avery",
    body: '',
    path: '/chess/multiplayer',
    always: false,
  },
});

describe('what is raised in the inbox', () => {
  test.each(['sqlite', 'postgres'] as const)(
    'reaches every device its person turned on, a minute later (%s)',
    (flavour) =>
      inPushWorld(async (world) => {
        await withPhone(world);
        await withPhone(world, 'carol');
        await (await world.on('bob', 'bob-laptop')).turnOn();
        await world.on('bob', 'bob-tablet');

        await world.raise('bob');
        expect(reached(await world.deliver(MINUTE_MS - 1))).toEqual([]);
        expect((await world.deliver(1)).pushes).toEqual([
          yourTurnOn('bob-laptop'),
          yourTurnOn('bob-phone'),
        ]);
        expect(reached(await world.deliver(HOUR_MS))).toEqual([]);
      }, flavour)
  );

  test.each([
    ['read', sql`UPDATE notifications SET read_at = created_at`],
    ['archived', sql`UPDATE notifications SET archived_at = created_at`],
    ['dismissed', sql`UPDATE notifications SET dismissed_at = created_at`],
    ['no longer true', sql`UPDATE notifications SET active = ${false}`],
  ])('stays in the app when it is %s within that minute', (_how, change) =>
    inPushWorld(async (world) => {
      await withPhone(world);
      await world.raise('bob');
      await world.db.run(change);
      expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);
    })
  );

  test('goes out at once when it cannot wait, and is not worth keeping for long', () =>
    inPushWorld(async (world) => {
      await withPhone(world);
      await world.raise('bob', { urgent: true });
      expect((await world.deliver()).pushes).toEqual([
        { ...yourTurnOn('bob-phone'), urgent: true, keptForMs: HOUR_MS },
      ]);
    }));
});

describe('a notice that was raised before', () => {
  test('stays in the app while sending is switched off, and is not sent later', () =>
    inPushWorld(async (world) => {
      await withPhone(world);
      await world.raise('bob', { resurface: true });
      expect(reached(await world.deliverSwitchedOff(MINUTE_MS))).toEqual([]);
      expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);

      await world.raise('bob', { resurface: true });
      expect(reached(await world.deliver(MINUTE_MS))).toEqual(['bob-phone']);
    }));

  test('is sent again when it is raised again, and not when it is only corrected', () =>
    inPushWorld(async (world) => {
      await withPhone(world);
      await world.raise('bob', { resurface: true });
      expect(reached(await world.deliver(MINUTE_MS))).toEqual(['bob-phone']);

      await world.raise('bob', { priority: 3 });
      expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);

      await world.raise('bob', { resurface: true });
      expect(reached(await world.deliver(MINUTE_MS))).toEqual(['bob-phone']);
    }));

  test('is sent once, as it last was, when it is raised twice within the minute', () =>
    inPushWorld(async (world) => {
      await withPhone(world);
      await world.raise('bob', { resurface: true });
      world.clock.advance(MINUTE_MS / 2);
      await world.raise('bob', {
        resurface: true,
        urgent: true,
        presentation: { title: 'Two hours left to move' },
      });
      expect(titles(await world.deliver())).toEqual(['Two hours left to move']);
      expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);
    }));
});

describe('a device that cannot be reached', () => {
  test('loses its address when its browser no longer takes pushes, not the wish for them', () =>
    inPushWorld(async (world) => {
      const phone = await withPhone(world);
      await world.raise('bob');
      world.answerNext('gone');
      const { refreshed } = await world.deliver(MINUTE_MS);
      expect(refreshed).toEqual(['bob']);
      expect(await phone.setup()).toMatchObject({
        endpoint: null,
        turnedOn: true,
      });
      expect(
        await world.db.query(sql<Record<string, unknown>>`
          SELECT endpoint, message_key, message_secret, server_key
            FROM notifications_push_devices`)
      ).toEqual([
        {
          endpoint: null,
          message_key: null,
          message_secret: null,
          server_key: null,
        },
      ]);
    }));

  test('is tried again, and still gets the push', () =>
    inPushWorld(async (world) => {
      await withPhone(world);
      await world.raise('bob');
      world.answerNext('failed', 'failed');
      expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);
      expect(reached(await world.deliver(10_000))).toEqual([]);
      expect(reached(await world.deliver(MINUTE_MS))).toEqual(['bob-phone']);
    }));

  test.each([
    ['a day', {}, 24],
    ['an hour, when it could not wait,', { urgent: true }, 1],
  ] as const)('hears nothing that is older than %s', (_age, raised, hours) =>
    inPushWorld(async (world) => {
      await withPhone(world);
      await world.raise('bob', raised);
      world.answerNext('failed');
      expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);
      expect(reached(await world.deliver(hours * HOUR_MS - MINUTE_MS))).toEqual(
        []
      );
    })
  );
});

describe('a device that changed', () => {
  test('gets nothing without an address, and everything under a new one', () =>
    inPushWorld(async (world) => {
      const phone = await withPhone(world);
      await world.raise('bob');
      world.answerNext('gone');
      expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);
      await world.raise('bob', { resurface: true });
      expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);
      await phone.turnOn(browserAddress('bob-phone-again'), true);
      await world.raise('bob', { resurface: true });
      expect(reached(await world.deliver(MINUTE_MS))).toEqual([
        'bob-phone-again',
      ]);
    }));

  test('gets nothing once somebody else signs in on it', () =>
    inPushWorld(async (world) => {
      await withPhone(world);
      await world.raise('bob');
      await world.signIn('guest', 'bob-phone');
      expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);
    }));

  test('gets nothing under an old server key, and is still known so the app can renew it', () =>
    inPushWorld(async (world) => {
      const phone = await withPhone(world);
      const before = await phone.setup();
      world.changeServerKey();
      await world.raise('bob');
      expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);
      const after = await phone.setup();
      expect(after.serverKey).not.toBe(before.serverKey);
      expect(after.endpoint).toBe(before.endpoint);

      await phone.turnOn();
      await world.raise('bob', { resurface: true });
      expect(reached(await world.deliver(MINUTE_MS))).toEqual(['bob-phone']);
    }));
});

describe('a push', () => {
  test('opens the page the inbox item opens, without what only the inbox needs', () =>
    inPushWorld(async (world) => {
      await withPhone(world);
      const pathOf = async (
        link: { path: string; params?: Record<string, string> } | null
      ) => {
        await world.raise('bob', {
          resurface: true,
          presentation: { title: 'Look', ...(link && { deepLink: link }) },
        });
        const { pushes } = await world.deliver(MINUTE_MS);
        return pushes[0]?.message.path;
      };
      expect(
        await pathOf({
          path: '/profile/user/[userId]',
          params: { userId: 'a b', username: 'avery', avatarConfig: '{}' },
        })
      ).toBe('/profile/user/a%20b');
      expect(await pathOf(null)).toBe('/notifications');
    }));

  test('says subtitle and body, and tells an Apple device to always show it', () =>
    inPushWorld(async (world) => {
      const phone = await world.on('bob', 'bob-phone');
      await phone.turnOn(
        browserAddress('bob-phone', 'https://web.push.apple.com')
      );
      await world.raise('bob', {
        presentation: {
          title: "You're low on time",
          subtitle: 'Daily game',
          body: '2 hours left to move.',
        },
      });
      const { pushes } = await world.deliver(MINUTE_MS);
      expect(pushes[0]?.message).toMatchObject({
        title: "You're low on time",
        body: 'Daily game\n2 hours left to move.',
        always: true,
      });
    }));
});
