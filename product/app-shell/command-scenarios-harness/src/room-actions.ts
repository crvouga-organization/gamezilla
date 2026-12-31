import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Rng } from '@platform/test-runtime-shared/rng';
import { NO_TROUBLE } from '@product/command-contents-harness/connection';
import type { Row } from '@product/command-contents-harness/database';
import type { Device } from '@product/command-contents-harness/people';
import { between, oneOf } from '@product/product-server-harness/arguments';
import { fieldsOf } from '@product/product-server-harness/commands';
import { token } from '@product/product-server-harness/recipes';
import { tokenOf } from '@product/product-server-harness/requests';
import type { RoomKind } from '@product/product-server-harness/room-visits';
import {
  enter,
  leave,
  ROOM_KINDS,
  seatsOf,
} from '@product/product-server-harness/room-visits';
import { onStage } from '@product/product-server-harness/stage';
import type { Asked } from './envelopes';
import { argumentsAsOf } from './envelopes';
import type { World } from './world';
import { deviceNamed, signInOf } from './world';

export const PLACES = ['viewing', 'hosting-from-lobby', 'lobby'] as const;
type Place = (typeof PLACES)[number];
export const ROOM_KIND_NAMES = ['space', 'match'] as const;

export type Visits<W extends World> = {
  readonly perform: (world: W, device: Device, asked: Asked) => Promise<void>;
  readonly inReach: (world: W) => readonly Device[];
  readonly look: (world: W) => void;
};

type Room = {
  readonly kind: RoomKind;
  readonly id: string;
  readonly place: Place;
};

const goesInWith =
  <W extends World>({ look }: Visits<W>) =>
  async (world: W, device: Device, room: Room): Promise<void> => {
    const { stage, parts } = world;
    const signIn = signInOf(world, device);
    await onStage(world, { stage, trouble: NO_TROUBLE }, (service) =>
      enter(
        {
          stage,
          device,
          token: signIn && tokenOf(device.person, signIn.session),
          ask: (request) => service.ask(parts.request(request)),
        },
        room
      )
    );
    look(world);
  };

export async function leavesEveryRoom(
  { stage }: World,
  device: Device
): Promise<void> {
  for (const seat of seatsOf(stage, device)) await leave(stage, seat);
}

function roomRecipe(kind: RoomKind, rng: Rng): JsonValue {
  const nearest = rng.next() < 0.7 ? 0 : between(rng, 1, 4);
  const spaces = ['hosted_space_id', 'space_id'];
  const nouns = kind === 'space' ? spaces : ['multiplayer_game_id'];
  return token('known', nearest, oneOf(rng, nouns));
}

const entersRoom = <W extends World>(visits: Visits<W>) =>
  defineAction<W, [string, RoomKind, JsonValue, Place]>({
    name: 'entersRoom',
    weight: 12,
    enabled: (world) => visits.inReach(world).length > 0,
    sample: (world) => (rng) => {
      const kind = oneOf(rng, ROOM_KIND_NAMES);
      return [
        oneOf(rng, visits.inReach(world)).name,
        kind,
        roomRecipe(kind, rng),
        rng.next() < 0.7 ? 'viewing' : oneOf(rng, PLACES),
      ];
    },
    act: async (world, ...[name, kind, recipe, place]) => {
      const device = visits.inReach(world).find((one) => one.name === name);
      if (device === undefined) return;
      visits.look(world);
      const { named } = ROOM_KINDS[kind];
      const wanted = { recipe: { [named]: recipe } };
      const given = fieldsOf(argumentsAsOf(world, device, wanted));
      const id = String(given[named]);
      await goesInWith(visits)(world, device, { kind, id, place });
    },
  });

const leavesRoom = <W extends World>({ inReach }: Visits<W>) => {
  const insideARoom = (world: W): readonly Device[] =>
    inReach(world).filter((device) => seatsOf(world.stage, device).length > 0);
  return defineAction<W, [string, number]>({
    name: 'leavesRoom',
    weight: 16,
    enabled: (world) => insideARoom(world).length > 0,
    sample: (world) => (rng) => [
      oneOf(rng, insideARoom(world)).name,
      between(rng, 0, 1),
    ],
    act: async (world, name, nth) => {
      const seats = seatsOf(world.stage, deviceNamed(world, name));
      const seat = seats[nth % Math.max(1, seats.length)];
      if (seat !== undefined) await leave(world.stage, seat);
    },
  });
};

const FROM_THE_OWN_SPACE = {
  requestId: token('fresh', 0),
  spaceId: token('known', 0, 'hosted_space_id'),
  spaceControl: token('control', 0),
};
const FIRST_MOVES = [
  ['white_id', 'e2e4'],
  ['black_id', 'e7e5'],
] as const;

const matchesIn = ({ memory }: World): readonly Row[] =>
  [...(memory.contents.get('chess_multiplayer_games')?.values() ?? [])].filter(
    ({ outcome }) => outcome === 'ongoing'
  );

function freeToPlay<W extends World>(
  world: W,
  { inReach }: Visits<W>
): readonly Device[] {
  const busy = new Set(matchesIn(world).flatMap((row) => Object.values(row)));
  return inReach(world).filter(({ member }) => !busy.has(member));
}

async function beginToPlay<W extends World>(
  world: W,
  visits: Visits<W>,
  people: readonly Device[]
): Promise<void> {
  const match = matchesIn(world).find((row) =>
    people.every(({ member }) => Object.values(row).includes(member))
  );
  if (match === undefined) return;
  const id = String(match['id']);
  for (const device of people)
    await goesInWith(visits)(world, device, {
      kind: 'match',
      id,
      place: 'viewing',
    });
  for (const [revision, [side, uci]] of FIRST_MOVES.entries())
    for (const device of people.filter(({ member }) => member === match[side]))
      await visits.perform(world, device, {
        name: 'playMultiplayerMove',
        recipe: { ...FROM_THE_OWN_SPACE, gameId: id, revision, uci },
      });
}

const meetsForALiveMatch = <W extends World>(visits: Visits<W>) =>
  defineAction<W, [string, string]>({
    name: 'meetsForALiveMatch',
    weight: 6,
    enabled: (world) =>
      new Set(freeToPlay(world, visits).map(({ person }) => person)).size > 1,
    sample: (world) => (rng) => {
      const people = freeToPlay(world, visits);
      const device = oneOf(rng, people);
      const others = people.filter(({ person }) => person !== device.person);
      return [device.name, oneOf(rng, others).name];
    },
    act: async (world, ...names) => {
      const inReach = visits.inReach(world);
      const people = names.flatMap((name) =>
        inReach.filter((device) => device.name === name)
      );
      if (people.length < names.length) return;
      for (const device of people)
        await visits.perform(world, device, {
          name: 'findChessOpponent',
          recipe: { ...FROM_THE_OWN_SPACE, timeControl: '5+0' },
        });
      await beginToPlay(world, visits, people);
    },
  });

export const roomSteps = <W extends World>(visits: Visits<W>) => ({
  entersRoom: entersRoom(visits),
  leavesRoom: leavesRoom(visits),
  meetsForALiveMatch: meetsForALiveMatch(visits),
});
