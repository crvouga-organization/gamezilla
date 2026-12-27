import { defineAction } from '@platform/test-runtime-shared/define-action';
import type {
  Action,
  CatalogAction,
} from '@platform/test-runtime-shared/effect';
import { Increment } from '@product/spaces-shared/counter';
import { oneOf } from './one-of';
import { undeliveredSaves } from './space-look';
import { GUESTS, HOST, PEOPLE } from './space-people';
import { isPlaying, playTogether } from './space-play';
import type { Place } from './space-record';
import { isKnownOut } from './space-record';
import type { SavedChange } from './space-server';
import type { SpaceWorld } from './space-world';
import { seen } from './space-world';

type AboutSomebody = {
  readonly name: string;
  readonly weight: number | ((world: SpaceWorld) => number);
  readonly people?: readonly string[];
  readonly prefer?: (world: SpaceWorld, person: string) => boolean;
  readonly suits: (world: SpaceWorld, person: string) => boolean;
  readonly act: (world: SpaceWorld, person: string) => Promise<void> | void;
};

function aboutSomebody(spec: AboutSomebody): Action<SpaceWorld, [string]> {
  const { name, weight, people = GUESTS, suits, act } = spec;
  const suited = (world: SpaceWorld): readonly string[] =>
    people.filter((person) => suits(world, person));
  return defineAction<SpaceWorld, [string]>({
    name,
    weight,
    enabled: (world) => suited(world).length > 0,
    sample: (world) => {
      const choices = suited(world);
      const preferred = choices.filter((person) =>
        spec.prefer?.(world, person)
      );
      return oneOf(preferred.length > 0 ? preferred : choices);
    },
    act,
  });
}

function whileOpen(
  ...places: readonly Place[]
): (world: SpaceWorld, person: string) => boolean {
  return ({ record }, person) =>
    record.stoppedBy() === null && places.includes(record.placeOf(person));
}

function ownChoice(
  ...places: readonly Place[]
): (world: SpaceWorld, person: string) => boolean {
  const isThere = whileOpen(...places);
  return (world, person) =>
    world.record.hasAccount(person) && isThere(world, person);
}

function joining({ changes }: SpaceWorld, person: string): SavedChange {
  return { person, deed: 'joined', run: changes.join };
}

function leaving({ changes }: SpaceWorld, person: string): SavedChange {
  return { person, deed: 'left', run: changes.leave };
}

function departureInFlight(world: SpaceWorld, person: string): boolean {
  const saves = world.record.shutOutBy(person) ?? [];
  return (
    world.calls.late() > 0 &&
    saves.some((save) => seen(world).undelivered.has(save))
  );
}

const joinSpace = aboutSomebody({
  name: 'joinSpace',
  weight: (world) =>
    GUESTS.some((person) => departureInFlight(world, person)) ? 24 : 4,
  prefer: departureInFlight,
  suits: ownChoice('out', 'listed'),
  act: async (world, person) => {
    await world.server.save(person, [joining(world, person)]);
    world.phones.reopen(person);
  },
});

const leaveSpace = aboutSomebody({
  name: 'leaveSpace',
  weight: 3,
  suits: ownChoice('in'),
  act: async (world, person) => {
    await world.server.save(person, [leaving(world, person)]);
  },
});

const changeMindAtOnce = aboutSomebody({
  name: 'changeMindAtOnce',
  weight: 2,
  suits: ownChoice('out', 'listed', 'in'),
  act: async (world, person) => {
    const both = [joining(world, person), leaving(world, person)];
    const isIn = world.record.placeOf(person) === 'in';
    await world.server.save(person, isIn ? both.reverse() : both);
    world.phones.reopen(person);
  },
});

const removePerson = aboutSomebody({
  name: 'removePerson',
  weight: ({ calls }) => (calls.expected() === 'arrives late' ? 12 : 3),
  suits: whileOpen('out', 'listed', 'in'),
  act: async ({ server, changes }, person) => {
    await server.save(HOST, [
      {
        person,
        deed: 'was removed',
        run: (ctx) => changes.remove(ctx, person),
      },
    ]);
  },
});

const addPerson = aboutSomebody({
  name: 'addPerson',
  weight: 2,
  suits: whileOpen('out'),
  act: async ({ server, changes }, person) => {
    await server.save(HOST, [
      { person, deed: 'was added', run: (ctx) => changes.add(ctx, person) },
    ]);
  },
});

const deleteAccount = aboutSomebody({
  name: 'deleteAccount',
  weight: 0.3,
  suits: (world, person) =>
    ownChoice('listed', 'in')(world, person) ||
    (ownChoice('out')(world, person) && world.record.departuresOf(person) > 0),
  act: async ({ server, changes }, person) => {
    await server.save(person, [
      { person, deed: 'deleted the account', run: changes.deleteAccount },
    ]);
  },
});

const stopSpace = defineAction<SpaceWorld>({
  name: 'stopSpace',
  weight: 0.2,
  enabled: ({ record }) => record.stoppedBy() === null,
  act: async ({ server, changes }) => {
    await server.save(HOST, [
      { person: HOST, deed: 'stopped the space', run: changes.leave },
    ]);
  },
});

const openLink = aboutSomebody({
  name: 'openLink',
  weight: 0.5,
  suits: (world, person) =>
    ownChoice('out', 'listed')(world, person) &&
    !world.phones.isConnected(person),
  act: ({ phones }, person) => phones.reopen(person),
});

const tapCounter = aboutSomebody({
  name: 'tapCounter',
  weight: 2,
  people: PEOPLE,
  suits: ({ phones }, person) => phones.isConnected(person),
  act: async (world, person) => {
    const { record, phones, intrusions } = world;
    const departures = record.departuresOf(person);
    const wasOut = isKnownOut(record, await undeliveredSaves(world), person);
    const answer = await phones.send(person, Increment({}));
    if (
      answer === 'committed' &&
      wasOut &&
      !record.isMember(person) &&
      record.departuresOf(person) === departures
    )
      intrusions.push(person);
  },
});

const startGame = aboutSomebody({
  name: 'startGame',
  weight: 5,
  suits: (world, person) => {
    const { seated, connectedAsMembers } = seen(world);
    return (
      !isPlaying(world) &&
      [HOST, person].every(
        (player) =>
          seated.includes(player) && connectedAsMembers.includes(player)
      )
    );
  },
  act: playTogether,
});

export const SPACE_ACTIONS: readonly CatalogAction<SpaceWorld>[] = [
  joinSpace,
  leaveSpace,
  changeMindAtOnce,
  removePerson,
  addPerson,
  deleteAccount,
  stopSpace,
  openLink,
  tapCounter,
  startGame,
];

export const AT_THE_SAME_TIME: readonly string[] = [
  joinSpace,
  leaveSpace,
  changeMindAtOnce,
  removePerson,
  addPerson,
  deleteAccount,
  stopSpace,
  tapCounter,
].map(({ name }) => name);
