import { SpaceRoomFactory } from '@libs/spaces-client-ts/create-space-room';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import { createSpaceRoomAuthorizer } from '@libs/spaces-shared-ts/space-room-authorize';
import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import type { Message } from '@pkgs/message-shared-ts/message';
import type {
  HarnessRoomClientPorts,
  RoomHarnessPeople,
  RoomHarnessServerPorts,
} from '@pkgs/room-root-harness-ts/api';
import { bootRoomHarness } from '@pkgs/room-root-harness-ts/boot';
import { NEARBY } from '@pkgs/room-root-harness-ts/connection-faults';
import type { RoomHarness } from '@pkgs/room-root-harness-ts/harness';
import { canonicalRoomJson } from '@pkgs/room-root-shared-ts/hash-room-state';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import type { RoomModule, RoomState } from '@pkgs/room-root-shared-ts/types';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import type { SpaceAudit } from './space-audit';
import { createSpaceAudit } from './space-audit';
import { SpaceDeviceStorage } from './space-device-storage';
import type { DeviceTimers } from './space-device-timers';
import { createDeviceTimers } from './space-device-timers';
import { spaceGame } from './space-game';
import type { MembershipChange, SpaceMembership } from './space-membership';
import { createSpaceMembership } from './space-membership';
import { devicesOf, grantsOf, HOST, SPACE_DEVICES } from './space-people';
import type { SpaceTraffic } from './space-traffic';
import { createSpaceTraffic } from './space-traffic';

export type SpaceArgs = {
  readonly guests: readonly string[];
  readonly devices: number;
  readonly aheadMs: Readonly<Record<string, number>>;
};

export type SpaceWorld = RoomHarness & {
  readonly membership: SpaceMembership;
  readonly traffic: SpaceTraffic;
  readonly audit: SpaceAudit;
  readonly deviceTimers: DeviceTimers;
  readonly clockOf: (device: string) => Clock;
};

type SpaceRoomModule = RoomModule<RoomState, Message, Message, string>;
type Authorizer = NonNullable<
  RoomHarnessServerPorts<RoomState, Message, Message>['authorize']
>;
type OpenClient = NonNullable<
  RoomHarnessPeople<RoomState, Message, Message>['openClient']
>;

export type SpaceParts = {
  readonly authorize: Authorizer;
  readonly serverModule: SpaceRoomModule;
  readonly clientModule: (clock: Clock) => ReturnType<typeof spaceModule>;
  readonly grantsOf: typeof grantsOf;
  readonly opened: (
    room: Awaited<ReturnType<OpenClient>>,
    device: string,
    timers: Timers
  ) => void;
};

const SPACE_ID = 'the-space';
const TOPIC = `space:${SPACE_ID}`;
const REDELIVERY_MS = 5_000;
const FLOOD = 50;

export function spaceStateShown(state: RoomState): string {
  const seated = Object.keys(SpaceMembersRoomAttr.seats.from(state)).sort();
  return canonicalRoomJson({
    ...state,
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(seated.map((id) => [id, { joinedAt: 'any time' }]))
    ),
  });
}

function spaceModule(authority: boolean, clock: Clock) {
  return {
    ...createSpaceModule(assertRoomModuleName('space'), [spaceGame], {
      now: clock.now,
      random: () => 0.5,
      authority,
    }),
    hash: spaceStateShown,
  };
}

export function productionSpaceParts(clock: Clock): SpaceParts {
  return {
    authorize: createSpaceRoomAuthorizer([spaceGame]),
    serverModule: spaceModule(true, clock),
    clientModule: (deviceClock) => spaceModule(false, deviceClock),
    grantsOf,
    opened: () => undefined,
  };
}

function clientOpener(
  parts: SpaceParts,
  clockOf: SpaceWorld['clockOf'],
  deviceTimers: DeviceTimers
): OpenClient {
  return async ({
    actor,
    storage,
    transport,
    timers,
    createId,
  }: HarnessRoomClientPorts) => {
    assert.instanceOf(storage, SpaceDeviceStorage, 'a device keeps its rooms');
    const device = actor.clientId;
    const clock = clockOf(device);
    const watched = deviceTimers.watched(device, timers);
    const room = await new SpaceRoomFactory(clock, watched, createId).create({
      spaceId: SPACE_ID,
      module: parts.clientModule(clock),
      kv: storage.kv,
      myId: actor.id,
      hostsSpace: actor.id === HOST,
      transport,
      clientId: () => device,
    });
    parts.opened(room, device, watched);
    return room;
  };
}

function membershipCommand({ id, person, change, by }: MembershipChange) {
  return {
    id: `space-membership:${id}`,
    identity: ROOM_SERVICE_IDENTITY,
    payload: ApplySpaceMembership({
      memberId: person,
      change,
      ...(by === undefined ? {} : { by }),
    }),
  };
}

function shutOutBy({ change, person }: MembershipChange): readonly string[] {
  if (change === 'joined') return [];
  return change === 'stopped'
    ? SPACE_DEVICES.map(({ id }) => id)
    : devicesOf(person);
}

export async function applyMembershipChange(
  { kit }: Pick<SpaceWorld, 'kit'>,
  change: MembershipChange
): Promise<void> {
  const applied = kit.server.injectServiceCommand(membershipCommand(change));
  for (const device of shutOutBy(change))
    if (kit.clients.has(device)) kit.node(device).closeFromServer();
  await applied;
}

export async function deliverMembership(
  world: Pick<SpaceWorld, 'kit' | 'membership'>
): Promise<void> {
  const owed = world.membership.waiting().length;
  for (let count = 0; count < owed; count += 1) {
    if (world.kit.isServerCrashed()) return;
    const change = world.membership.deliverNext();
    if (change !== null) await applyMembershipChange(world, change);
  }
}

function cutOff(room: RoomHarness | null, person: string): void {
  for (const device of devicesOf(person))
    if (room?.kit.clients.has(device) === true)
      room.kit.net(device).set('down');
}

type SpaceBooks = Pick<
  SpaceWorld,
  'membership' | 'traffic' | 'deviceTimers' | 'clockOf'
>;

async function bootSpaceRoom(
  session: Session,
  parts: SpaceParts,
  { membership, traffic, deviceTimers, clockOf }: SpaceBooks
): Promise<RoomHarness> {
  const opened: { room: RoomHarness | null } = { room: null };
  const authorize: Authorizer = (identity, topic, command, grants) => {
    if (devicesOf(identity).length > 0)
      traffic.arrived(command.id, {
        person: identity,
        place: membership.placeOf(identity),
        payload: command.payload,
      });
    if (traffic.unprompted().length > FLOOD) cutOff(opened.room, identity);
    return parts.authorize(identity, topic, command, grants);
  };
  opened.room = await bootRoomHarness(
    session,
    {
      module: parts.serverModule,
      domainOpArbs: () => [],
      toPayload: () => {
        throw new Error('a space takes named actions only');
      },
    },
    { clientCount: 0, mildFaults: false },
    {
      topic: TOPIC,
      authorize,
      grantsFor: ({ id }) => parts.grantsOf(membership.placeOf(id)),
      openClientStorage: ({ clientId }) =>
        new SpaceDeviceStorage(SPACE_ID, clientId),
      openClient: clientOpener(parts, clockOf, deviceTimers),
      carryOnAfterMs: 500,
      healthyNetwork: NEARBY,
    }
  );
  return opened.room;
}

async function seatEverybody(
  world: SpaceWorld,
  { guests, devices }: SpaceArgs
): Promise<void> {
  for (const guest of guests) world.membership.join(guest);
  await deliverMembership(world);
  for (const { id, person } of SPACE_DEVICES.slice(0, devices))
    await world.kit.addClient({ id, identity: person, clientId: id });
  await world.kit.runFor(100);
}

export async function openSpaceWorld(
  session: Session,
  args: SpaceArgs,
  partsFor: (clock: Clock) => SpaceParts = productionSpaceParts
): Promise<SpaceWorld> {
  const { clock, timers } = session.ports;
  const books: SpaceBooks = {
    membership: createSpaceMembership(),
    traffic: createSpaceTraffic(),
    deviceTimers: createDeviceTimers(),
    clockOf: (device) => ({
      now: () => clock.now() + (args.aheadMs[device] ?? 0),
    }),
  };
  const room = await bootSpaceRoom(session, partsFor(clock), books);
  const world: SpaceWorld = {
    ...room,
    ...books,
    audit: createSpaceAudit({
      module: spaceModule(true, clock),
      storage: room.kit.storage,
      topic: TOPIC,
      authorOf: books.traffic.authorOf,
    }),
  };
  await seatEverybody(world, args);
  const retry = timers.setInterval(() => {
    void deliverMembership(world);
  }, REDELIVERY_MS);
  session.onDispose(() => timers.clearInterval(retry));
  return world;
}

export function serverState({ kit }: SpaceWorld): RoomState {
  return kit.server.getCommittedState();
}

export function deviceState(world: SpaceWorld, device: string): RoomState {
  return present(world.kit.clients.get(device), `device ${device}`).snapshot();
}
