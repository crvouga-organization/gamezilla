import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  hubIndexOf,
  hubNameAt,
} from '@platform/pubsub-websocket-server/hub-seat';
import { createPhones, openTown } from './hub-town';

const phones = createPhones();
beforeAll(phones.layOut);
afterAll(phones.clearAway);

type Town = ReturnType<typeof openTown>;
type Server = ReturnType<Town['server']>;

function peopleAt(index: number, count: number, howMany: number): string[] {
  const found: string[] = [];
  for (let at = 0; at < 1_000_000 && found.length < howMany; at += 1)
    if (hubIndexOf(`user:${String(at)}`, count) === index)
      found.push(String(at));
  expect(found).toHaveLength(howMany);
  return found;
}

async function comeIn(server: Server, people: readonly string[]) {
  for (const person of people) await server.connect(person);
}

async function hubsToldBy(server: Server, index = 0): Promise<number> {
  const [person = ''] = peopleAt(index, 1_024, 1);
  await server.publish(`user:${person}`, 'anything new?');
  return server.ring.count();
}

async function twoHubs(crowdedAt: number, options = {}) {
  const town = openTown(crowdedAt);
  const server = town.server(options);
  const [first = ''] = peopleAt(1, 2, 1);
  await comeIn(server, [...peopleAt(0, 1_024, crowdedAt), first]);
  expect(server.ring.count()).toBe(2);
  return { town, server };
}

describe('a hub that did not hear of a split', () => {
  test('is told before anybody lives in its new half', async () => {
    const { server, town } = await twoHubs(6);
    const behind = town.server();
    expect(await hubsToldBy(behind)).toBe(2);
    const [moved = ''] = peopleAt(3, 4, 1);

    town.unreachable.add(hubNameAt(1));
    await comeIn(server, peopleAt(0, 1_024, 7).slice(6));
    expect(await hubsToldBy(server)).toBe(4);
    expect(await server.connect(moved)).toBeNull();

    town.unreachable.clear();
    const phone = await server.connect(moved);
    await behind.publish(`user:${moved}`, 'hello');
    expect(phone?.heard).toEqual(['"hello"']);
    expect(behind.ring.count()).toBe(4);
  });
});

describe('two crowded hubs', () => {
  test('ask at once and get one split', async () => {
    const { server } = await twoHubs(6);
    await comeIn(server, peopleAt(1, 1_024, 5));
    await Promise.all([
      server.connect(peopleAt(0, 1_024, 7)[6] ?? ''),
      server.connect(peopleAt(1, 1_024, 6)[5] ?? ''),
    ]);
    expect(await hubsToldBy(server)).toBe(4);
  });
});

describe('a crowded hub that cannot reach the first one', () => {
  test('takes people in as before and asks again later', async () => {
    const { server, town } = await twoHubs(4);
    town.unreachable.add(hubNameAt(0));
    const people = peopleAt(1, 1_024, 104);
    await comeIn(server, people.slice(0, 50));
    expect(town.crowds().get(hubNameAt(1))).toBe(51);
    expect(await hubsToldBy(server, 1)).toBe(2);

    town.unreachable.clear();
    await comeIn(server, people.slice(50));
    expect(await hubsToldBy(server, 1)).toBe(4);
  });
});

describe('news for the followers of a topic', () => {
  const followed = (find: () => Promise<ReadonlyMap<string, string[]>>) => ({
    routeOf: () => 'followers' as const,
    followersOf: find,
  });

  test('travels only to the hubs where they are connected', async () => {
    const [one = ''] = peopleAt(1, 2, 1);
    const { town } = await twoHubs(6);
    const server = town.server(
      followed(async () => new Map([['room:a', [`user:${one}`]]]))
    );
    expect(await hubsToldBy(server)).toBe(2);
    const phone = await server.connect(one, 'room:a');
    town.requests.length = 0;
    await server.publish('room:a', 1);
    expect(phone?.heard).toEqual(['1']);
    expect(town.requests).toEqual([hubNameAt(1)]);
  });

  test('travels to every hub when nobody knows who they are', async () => {
    const { town } = await twoHubs(6);
    for (const find of [
      async () => new Map<string, string[]>(),
      () => Promise.reject(new Error('the database is away')),
    ]) {
      const server = town.server(followed(find));
      await server.publish('room:a', 0);
      town.requests.length = 0;
      await server.publish('room:a', 1);
      expect(new Set(town.requests)).toEqual(
        new Set([hubNameAt(0), hubNameAt(1)])
      );
    }
  });

  test('needs nobody to look them up while there is one hub', async () => {
    let lookups = 0;
    const server = openTown(6).server(
      followed(async () => {
        lookups += 1;
        return new Map();
      })
    );
    const phone = await server.connect('ada', 'room:a');
    await server.publish('room:a', 1);
    expect(phone?.heard).toEqual(['1']);
    expect(lookups).toBe(0);
  });
});
