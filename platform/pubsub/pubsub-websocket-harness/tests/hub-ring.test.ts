import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  hubIndexOf,
  hubNameAt,
  MAX_HUBS,
  seated,
  seatIn,
} from '@platform/pubsub-websocket-server/hub-seat';
import { hubUpgradeRequest } from '@platform/pubsub-websocket-server/hub-upgrade';
import { createPhones, openTown } from './hub-town';

const phones = createPhones();
beforeAll(phones.layOut);
afterAll(phones.clearAway);

const people = (count: number, from = 0) =>
  Array.from({ length: count }, (_, at) => `person-${String(from + at)}`);

const COUNTS = Array.from({ length: 11 }, (_, power) => 2 ** power);

describe('where somebody is connected', () => {
  test('stays the same while there are as many hubs', () => {
    for (const count of COUNTS)
      expect(hubIndexOf('user:one', count)).toBe(hubIndexOf('user:one', count));
    expect(hubNameAt(hubIndexOf('user:one', 1))).toBe('hub');
  });

  test('changes for half of the people when a hub splits, and only to its new half', () => {
    for (const count of COUNTS.slice(0, -1)) {
      let moved = 0;
      for (const person of people(2_000)) {
        const before = hubIndexOf(person, count);
        const after = hubIndexOf(person, count * 2);
        expect([before, before + count]).toContain(after);
        if (after !== before) moved += 1;
      }
      expect(moved).toBeGreaterThan(850);
      expect(moved).toBeLessThan(1_150);
    }
  });

  test('is spread evenly over the hubs', () => {
    const crowds = new Array<number>(16).fill(0);
    for (const person of people(16_000)) {
      const at = hubIndexOf(`user:${person}`, 16);
      crowds[at] = (crowds[at] ?? 0) + 1;
    }
    expect(Math.min(...crowds)).toBeGreaterThan(850);
    expect(Math.max(...crowds)).toBeLessThan(1_150);
  });

  test('is never asked for a number of hubs that cannot be split', () => {
    for (const count of [0, 3, 1.5, MAX_HUBS * 2])
      expect(() => hubIndexOf('user:one', count)).toThrow();
  });
});

describe('the seat of a hub', () => {
  const plain = () => new Request('https://app.example/api/pubsub');

  test('travels with a request', () => {
    const seat = { index: 5, count: 8 };
    expect(seatIn(seated(plain(), seat))).toEqual(seat);
    expect(seatIn(plain())).toBeNull();
  });

  test('is not taken from whoever connects', () => {
    const forged = seated(plain(), { index: 700, count: 1_024 });
    expect(seatIn(hubUpgradeRequest(forged, ['doorbell:x'], null))).toBeNull();
    expect(
      seatIn(hubUpgradeRequest(forged, ['user:a'], { index: 0, count: 1 }))
    ).toEqual({ index: 0, count: 1 });
  });

  test('is ignored when it makes no sense', () => {
    for (const seat of [
      '',
      '1',
      '2/2',
      '-1/4',
      '1/3',
      '0/2048',
      '0/1/1',
      'a/b',
    ])
      expect(
        seatIn(
          new Request('https://x.example', {
            headers: { 'x-pubsub-hub': seat },
          })
        )
      ).toBeNull();
  });
});

describe('a crowd that outgrows one hub', () => {
  async function crowd(size: number, crowdedAt: number) {
    const town = openTown(crowdedAt);
    const server = town.server();
    for (const person of people(size)) {
      await server.connect(person, 'system:news');
      await bringBack(town, server);
    }
    return { town, server };
  }

  async function bringBack(
    town: ReturnType<typeof openTown>,
    server: ReturnType<ReturnType<typeof openTown>['server']>
  ): Promise<void> {
    for (let round = 0; round < 12; round += 1) {
      const away = [...town.homes].filter(([, phone]) => !phone.isOpen);
      if (away.length === 0) return;
      for (const [person] of away) await server.connect(person, 'system:news');
    }
  }

  test('needs no second hub while there is room', async () => {
    const { town } = await crowd(10, 10);
    expect([...town.crowds()]).toEqual([['hub', 10]]);
    expect(new Set(town.requests)).toEqual(new Set(['hub']));
  });

  test('is split until nobody is squeezed, and everybody still hears their own news once', async () => {
    const { town, server } = await crowd(200, 20);
    expect(server.ring.count()).toBeGreaterThanOrEqual(8);
    expect(Math.max(...town.crowds().values())).toBeLessThanOrEqual(60);
    expect([...town.crowds().values()].reduce((sum, one) => sum + one)).toBe(
      200
    );
    for (const person of people(200))
      await server.publish(`user:${person}`, { for: person });
    for (const [person, phone] of town.homes)
      expect(phone.heard).toEqual([JSON.stringify({ for: person })]);
  });

  test('hears news for everybody once, wherever they are connected', async () => {
    const { town } = await crowd(100, 20);
    await town.server().publish('system:news', { hello: 1 });
    for (const phone of town.homes.values())
      expect(phone.heard).toEqual(['{"hello":1}']);
  });

  test('is found by a server that has just started, which then knows its way', async () => {
    const { server, town } = await crowd(100, 20);
    town.sleep();
    const fresh = town.server();
    const far = [...town.homes.keys()].find(
      (person) => hubIndexOf(`user:${person}`, server.ring.count()) !== 0
    );
    expect(far).toBeDefined();
    town.requests.length = 0;
    await fresh.publish(`user:${String(far)}`, 1);
    expect(town.homes.get(String(far))?.heard).toEqual(['1']);
    expect(town.requests).toHaveLength(2);
    await fresh.publish(`user:${String(far)}`, 2);
    expect(town.homes.get(String(far))?.heard).toEqual(['1', '2']);
    expect(town.requests).toHaveLength(3);
  });
});
