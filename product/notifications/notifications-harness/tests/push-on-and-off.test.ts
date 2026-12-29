import { describe, expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import {
  isPushEndpoint,
  mustShowEveryPush,
  pushAddress,
} from '@product/notifications-push-shared/push-address';
import { NOTIFICATIONS_PRIVACY } from '@product/notifications-shared/account-privacy';
import {
  browserAddress,
  inPushWorld,
  MINUTE_MS,
  type PushWorld,
  reached,
} from './push-world';

const reachedOf = async (world: PushWorld, person = 'bob') => {
  await world.raise(person, { resurface: true });
  return reached(await world.deliver(MINUTE_MS));
};

const OFF = { endpoint: null, turnedOn: false };

const noRoom = (): Promise<never> =>
  Promise.reject(new Error('push has no room'));

const NO_ROOMS: Parameters<typeof NOTIFICATIONS_PRIVACY.erase>[1] = {
  read: noRoom,
  hasAuthority: noRoom,
  setAvailability: noRoom,
  send: noRoom,
  disconnect: noRoom,
  sendAndDisconnect: noRoom,
  eraseIdentity: noRoom,
};

describe('turning notifications on for a device', () => {
  test('is known for that device and that person alone', () =>
    inPushWorld(async (world) => {
      const phone = await world.on('bob', 'phone');
      expect(await phone.setup()).toMatchObject(OFF);
      await phone.turnOn();
      expect(await phone.setup()).toMatchObject({
        endpoint: browserAddress('phone').endpoint,
        turnedOn: true,
      });
      const laptop = await world.on('bob', 'laptop');
      expect(await laptop.setup()).toMatchObject(OFF);
      const carols = await world.on('carol', 'phone');
      expect(await carols.setup()).toMatchObject(OFF);
    }));

  test('twice keeps one push per notice', () =>
    inPushWorld(async (world) => {
      const phone = await world.on('bob', 'phone');
      await phone.turnOn();
      await phone.turnOn();
      expect(await reachedOf(world)).toEqual(['phone']);
    }));

  test('moves the device to whoever turned it on last', () =>
    inPushWorld(async (world) => {
      await (await world.on('bob', 'phone')).turnOn();
      await (await world.on('carol', 'phone')).turnOn();
      expect(await reachedOf(world, 'bob')).toEqual([]);
      expect(await reachedOf(world, 'carol')).toEqual(['phone']);
    }));

  test('moves a browser that came back as a new device', () =>
    inPushWorld(async (world) => {
      const address = browserAddress('phone');
      await (await world.on('bob', 'before-reset')).turnOn(address);
      const again = await world.on('bob', 'after-reset');
      await again.turnOn(address);
      expect(await reachedOf(world)).toEqual(['phone']);
      await again.turnOff();
      expect(await reachedOf(world)).toEqual([]);
    }));
});

describe('turning notifications off', () => {
  test('ends them on that device only, and they can be turned on again', () =>
    inPushWorld(async (world) => {
      const phone = await world.on('bob', 'phone');
      await phone.turnOn();
      await (await world.on('bob', 'laptop')).turnOn();
      await phone.turnOff();
      expect(await phone.setup()).toMatchObject(OFF);
      expect(await reachedOf(world)).toEqual(['laptop']);
      await phone.turnOn();
      expect(await reachedOf(world)).toEqual(['laptop', 'phone']);
    }));

  test('is not undone by a browser that renews its address afterwards', () =>
    inPushWorld(async (world) => {
      const phone = await world.on('bob', 'phone');
      const again = browserAddress('phone-again');
      await phone.turnOn(again, true);
      expect(await phone.setup()).toMatchObject(OFF);
      await phone.turnOn();
      await phone.turnOff();
      await phone.turnOn(again, true);
      expect(await phone.setup()).toMatchObject(OFF);
      expect(await reachedOf(world)).toEqual([]);
    }));

  test("leaves another person's choice on a shared device alone", () =>
    inPushWorld(async (world) => {
      const bobs = await world.on('bob', 'phone');
      await bobs.turnOn();
      await (await world.on('guest', 'phone')).turnOff();
      expect((await bobs.setup()).endpoint).toBe(
        browserAddress('phone').endpoint
      );
    }));

  test('happens when an account is closed, and erasing it leaves no trace', () =>
    inPushWorld(async (world) => {
      const phone = await world.on('bob', 'phone');
      await phone.turnOn();
      await (await world.on('carol', 'tablet')).turnOn();
      await NOTIFICATIONS_PRIVACY.withdraw(phone.ctx);
      expect(await reachedOf(world)).toEqual([]);
      await NOTIFICATIONS_PRIVACY.erase(phone.ctx, NO_ROOMS);
      expect(
        await world.db.query(sql<Record<string, unknown>>`
          SELECT user_id, device_id, endpoint, message_secret
            FROM notifications_push_devices
           WHERE deleted_at IS NOT NULL`)
      ).toEqual([
        {
          user_id: null,
          device_id: null,
          endpoint: null,
          message_secret: null,
        },
      ]);
      expect(await reachedOf(world, 'carol')).toEqual(['tablet']);
    }));
});

describe('an address a browser hands over', () => {
  test.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
  ])('is taken from %s', (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(true);
    expect(mustShowEveryPush(endpoint)).toBe(endpoint.includes('apple'));
  });

  test.each([
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/fcm/send/abc',
    'https://someone@fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com.example.com/abc',
    'https://notpush.apple.com/abc',
    'https://push.apple.com/abc',
    'https://10.0.0.1/abc',
    'https://localhost/abc',
    'not an address',
  ])('is refused from %s', (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(false);
  });

  test('is refused with keys of the wrong length', () => {
    const address = { ...browserAddress('phone'), serverKey: 'A'.repeat(87) };
    expect(pushAddress.safeParse(address).success).toBe(true);
    for (const broken of [
      { messageKey: 'short' },
      { messageSecret: `${address.messageSecret}A` },
      { serverKey: '' },
      { endpoint: `${address.endpoint}${'a'.repeat(2_048)}` },
    ])
      expect(pushAddress.safeParse({ ...address, ...broken }).success).toBe(
        false
      );
  });
});
