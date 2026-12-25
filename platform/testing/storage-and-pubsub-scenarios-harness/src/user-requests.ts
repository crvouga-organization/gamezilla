import { breakRule } from '@libs/storage-scenarios-harness-ts/kept-contracts';
import { readBytes } from '@pkgs/object-store-root-shared-ts/helpers';
import type { StoredObject } from '@pkgs/object-store-root-shared-ts/interface';
import type { ObjectRule, ObjectWorld, Version } from './object-world';
import { NAMES, nameAt, placeOf, use, userAt } from './object-world';
import type { Breach, Interval } from './register-history';
import {
  acknowledge,
  beginWrite,
  judgeReading,
  judgeSighting,
  nextTurn,
} from './register-history';

function store(world: ObjectWorld, version: Version): void {
  const { user, text } = version;
  const name = nameAt(version.name);
  const bytes = new TextEncoder().encode(text);
  const type = `text/${text}`;
  const write = beginWrite(world.registers, placeOf(user, name), {
    by: userAt(user).name,
    value: `${text} ${type} ${String(bytes.byteLength)}`,
  });
  use(world, user, {
    verb: 'put',
    ask: (objects) => objects.put(name, bytes, type),
    then: () => acknowledge(world.registers, write),
    otherwise: () => {
      world.unclear.push(version);
    },
  });
}

export function put(world: ObjectWorld, user: number, name: number): void {
  const { tally } = world;
  tally.versions += 1;
  const text = `v${String(tally.versions)}-${'x'.repeat(tally.versions % 4)}`;
  store(world, { user, name, text });
}

export function putAgain(world: ObjectWorld): void {
  const version = world.unclear.pop();
  if (version !== undefined) store(world, version);
}

export function erase(
  world: ObjectWorld,
  user: number,
  names: readonly number[]
): void {
  const wanted = names.map(nameAt);
  const writes = wanted.map((name) =>
    beginWrite(world.registers, placeOf(user, name), {
      by: userAt(user).name,
      value: null,
    })
  );
  const [only] = wanted;
  use(world, user, {
    verb: 'erase',
    ask: (objects) =>
      only !== undefined && wanted.length === 1
        ? objects.delete(only)
        : objects.deleteMany(wanted),
    then: () => {
      for (const write of writes) acknowledge(world.registers, write);
    },
  });
}

type Asked = { readonly user: number; readonly since: number };

function intervalOf(
  { registers, tally }: ObjectWorld,
  { user, since }: Asked,
  name: string
): Interval {
  const { name: author, isCached } = userAt(user);
  return {
    key: placeOf(user, name),
    since,
    until: nextTurn(registers),
    ...(isCached && !tally.isCacheExpired ? { knowsOnly: author } : {}),
  };
}

function isFromAnotherFolder(
  { registers }: ObjectWorld,
  user: number,
  value: string | null
): boolean {
  return [...registers.writes].some(
    ([place, writes]) =>
      !place.startsWith(`${userAt(user).folder}/`) &&
      writes.some((write) => write.value === value)
  );
}

function reportRead(
  world: ObjectWorld,
  user: number,
  value: string | null,
  breach: Breach
): void {
  const isOutdated = breach.kind === 'outdated';
  const wrongContent = isFromAnotherFolder(world, user, value)
    ? 'apart'
    : 'whole';
  const outdated = userAt(user).isCached ? 'cached' : 'current';
  breakRule(
    world.findings,
    isOutdated ? outdated : wrongContent,
    `${userAt(user).name}: ${breach.evidence}`
  );
}

async function describe(found: StoredObject | null): Promise<string | null> {
  if (found === null) return null;
  const text = new TextDecoder().decode(await readBytes(found.body));
  return `${text} ${found.contentType} ${String(found.size)}`;
}

export function read(world: ObjectWorld, user: number, at: number): void {
  const name = nameAt(at);
  const asked = { user, since: nextTurn(world.registers) };
  use(world, user, {
    verb: 'read',
    ask: async (objects) => describe(await objects.get(name)),
    then: (value) => {
      const breach = judgeReading(world.registers, {
        ...intervalOf(world, asked, name),
        value,
      });
      if (breach !== null) reportRead(world, user, value, breach);
    },
  });
}

function judgeThere(
  world: ObjectWorld,
  asked: Asked,
  seen: { readonly name: string; readonly isThere: boolean },
  rule: ObjectRule
): void {
  const breach = judgeSighting(world.registers, {
    ...intervalOf(world, asked, seen.name),
    isThere: seen.isThere,
  });
  if (breach !== null)
    breakRule(
      world.findings,
      userAt(asked.user).isCached ? 'cached' : rule,
      `${userAt(asked.user).name}: ${breach.evidence}`
    );
}

export function look(world: ObjectWorld, user: number, at: number): void {
  const name = nameAt(at);
  const asked = { user, since: nextTurn(world.registers) };
  use(world, user, {
    verb: 'look',
    ask: (objects) => objects.head(name),
    then: (isThere) => judgeThere(world, asked, { name, isThere }, 'current'),
  });
}

export function list(world: ObjectWorld, user: number): void {
  const asked = { user, since: nextTurn(world.registers) };
  use(world, user, {
    verb: 'list',
    ask: (objects) => objects.listKeys(),
    then: (names) => {
      const expected = NAMES.filter((name) => names.includes(name));
      if (names.join() !== expected.join())
        breakRule(
          world.findings,
          'listed',
          `${userAt(user).name} was told: ${names.join(', ')}`
        );
      for (const name of NAMES)
        judgeThere(
          world,
          asked,
          { name, isThere: names.includes(name) },
          'listed'
        );
    },
  });
}

const READINGS = [read, look, list] as const;
const CHANGES = [
  put,
  (world: ObjectWorld, user: number, at: number) => erase(world, user, [at]),
] as const;

export const WAYS_TO_READ = READINGS.length;
export const WAYS_TO_CHANGE = CHANGES.length;

export function changeWhileReading(
  world: ObjectWorld,
  user: number,
  at: number,
  way: number
): void {
  READINGS[way % WAYS_TO_READ]?.(world, user, at);
  CHANGES[Math.floor(way / WAYS_TO_READ)]?.(world, user, at);
}
