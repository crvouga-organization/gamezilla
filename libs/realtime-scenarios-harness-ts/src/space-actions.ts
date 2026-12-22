import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { Increment } from '@libs/spaces-shared-ts/counter';
import { SelectGame, ShowGameScreen } from '@libs/spaces-shared-ts/games';
import { NoteActivity } from '@libs/spaces-shared-ts/space-activity';
import {
  SpaceDeviceCommand,
  SpaceDeviceControlAttr,
  UseSpaceDevice,
} from '@libs/spaces-shared-ts/space-device-control';
import {
  AnnounceMemberJoined,
  AnnounceRenamed,
} from '@libs/spaces-shared-ts/space-log-messages';
import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import type { Action } from '@pkgs/harness-root-shared-ts/effect';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import type { Message } from '@pkgs/message-shared-ts/message';
import { connected } from '@pkgs/room-root-harness-ts/observations';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import { WIRE_VERSION } from '@pkgs/room-root-shared-ts/wire';
import fc from 'fast-check';
import { SPACE_GAME } from './space-game';
import { devicesOf, GUESTS, HOST, personOf } from './space-people';
import { gameCommand, nextGameChoices, TIMED_SOLO_GAME } from './space-play';
import type { SpaceWorld } from './space-world';
import {
  applyMembershipChange,
  deliverMembership,
  deviceState,
} from './space-world';

type FromDevice<Details> = {
  readonly device: string;
  readonly details: Details;
};

export function devicesInTheSpace(world: SpaceWorld): readonly string[] {
  return connected(world).filter(
    (device) => world.membership.placeOf(personOf(device)) !== null
  );
}

function send(world: SpaceWorld, device: string, payload: Message): void {
  const room = world.kit.clients.get(device)?.room() ?? null;
  world.traffic.someoneActed();
  const id = room?.command(payload).id ?? null;
  if (id !== null) world.traffic.chosen(id);
}

type Moment = {
  readonly device: string;
  readonly person: string;
  readonly state: RoomState;
  readonly now: number;
};

function momentOn(world: SpaceWorld, device: string): Moment {
  return {
    device,
    person: personOf(device),
    state: deviceState(world, device),
    now: Math.floor(world.clockOf(device).now()),
  };
}

function deviceAction<Details>(spec: {
  readonly name: string;
  readonly weight: number;
  readonly details: fc.Arbitrary<Details>;
  readonly useful?: (moment: Moment) => boolean;
  readonly payload: (moment: Moment, details: Details) => Message;
}): Action<SpaceWorld, [FromDevice<Details>]> {
  const from = (world: SpaceWorld): readonly string[] =>
    devicesInTheSpace(world).filter(
      (device) => spec.useful?.(momentOn(world, device)) ?? true
    );
  return defineAction<SpaceWorld, [FromDevice<Details>]>({
    name: spec.name,
    weight: spec.weight,
    enabled: (world) => from(world).length > 0,
    sample: (world) =>
      gen(
        fc.record({
          device: fc.constantFrom(...from(world)),
          details: spec.details,
        })
      ),
    act: (world, { device, details }) => {
      if (world.kit.clients.get(device)?.isCrashed() !== false) return;
      send(world, device, spec.payload(momentOn(world, device), details));
    },
  });
}

const nothing = fc.constant(null);

const chooseGame = deviceAction({
  name: 'chooseGame',
  weight: 1,
  details: fc.constantFrom(SPACE_GAME, null),
  payload: (_moment, game) => SelectGame({ game }),
});

const showScreen = deviceAction({
  name: 'showScreen',
  weight: 1,
  details: fc.constantFrom('choices', 'setup', 'table'),
  payload: (_moment, screen) => ShowGameScreen({ screen }),
});

const renameSpace = deviceAction({
  name: 'renameSpace',
  weight: 1,
  details: fc.constantFrom('Friday night', 'The final'),
  payload: (_moment, title) => AnnounceRenamed({ title }),
});

const tapCounter = deviceAction({
  name: 'tapCounter',
  weight: 2,
  details: nothing,
  payload: () => Increment({}),
});

const greetAfterJoining = deviceAction({
  name: 'greetAfterJoining',
  weight: 1,
  details: nothing,
  payload: ({ person }) => AnnounceMemberJoined({ memberId: person }),
});

const noteActivity = deviceAction({
  name: 'noteActivity',
  weight: 1,
  details: nothing,
  payload: ({ device, now }) => NoteActivity({ clientId: device, at: now }),
});

const takeControl = deviceAction({
  name: 'takeControl',
  weight: 2,
  details: nothing,
  useful: ({ state, person, device }) =>
    SpaceDeviceControlAttr.controls.from(state)[person]?.clientId !== device,
  payload: ({ state, person, device }) =>
    UseSpaceDevice({
      clientId: device,
      expectedToken:
        SpaceDeviceControlAttr.controls.from(state)[person]?.token ?? null,
    }),
});

type GameTurn = { readonly device: string; readonly choice: GameSessionInput };

function gameTurns(world: SpaceWorld): readonly GameTurn[] {
  return devicesInTheSpace(world).flatMap((device) => {
    const { state, person } = momentOn(world, device);
    return nextGameChoices(state, person).map((choice) => ({ device, choice }));
  });
}

function choose(world: SpaceWorld, { device, choice }: GameTurn): void {
  if (world.kit.clients.get(device)?.isCrashed() !== false) return;
  const { state, person, now } = momentOn(world, device);
  send(world, device, gameCommand(state, person, choice, now));
}

const continueGame = defineAction<SpaceWorld, [GameTurn]>({
  name: 'continueGame',
  weight: 4,
  enabled: (world) => gameTurns(world).length > 0,
  sample: (world) => gen(fc.constantFrom(...gameTurns(world))),
  act: choose,
});

function hostDevices(world: SpaceWorld): readonly string[] {
  return devicesInTheSpace(world).filter((id) => personOf(id) === HOST);
}

const startTimedGame = defineAction<SpaceWorld, [string]>({
  name: 'startTimedGame',
  weight: 2,
  enabled: (world) => hostDevices(world).length > 0,
  sample: (world) => gen(fc.constantFrom(...hostDevices(world))),
  act: (world, device) => {
    for (const choice of TIMED_SOLO_GAME) choose(world, { device, choice });
  },
});

function peopleOutside({ membership }: SpaceWorld): readonly string[] {
  return membership.stopped()
    ? []
    : GUESTS.filter((guest) => membership.placeOf(guest) === null);
}

function guestsInside({ membership }: SpaceWorld): readonly string[] {
  return GUESTS.filter((guest) => membership.placeOf(guest) === 'guest');
}

const joinSpace = defineAction<SpaceWorld, [string]>({
  name: 'joinSpace',
  weight: 2,
  enabled: (world) => peopleOutside(world).length > 0,
  sample: (world) => gen(fc.constantFrom(...peopleOutside(world))),
  act: async (world, person) => {
    world.traffic.someoneActed();
    world.membership.join(person);
    await deliverMembership(world);
    for (const device of devicesOf(person))
      if (world.kit.clients.get(device)?.isCrashed() === false)
        await world.kit.node(device).reconnect();
  },
});

const leaveSpace = defineAction<SpaceWorld, [string]>({
  name: 'leaveSpace',
  weight: 1,
  enabled: (world) => guestsInside(world).length > 0,
  sample: (world) => gen(fc.constantFrom(...guestsInside(world))),
  act: async (world, person) => {
    world.traffic.someoneActed();
    world.membership.leave(person);
    await deliverMembership(world);
  },
});

const removePerson = defineAction<SpaceWorld, [string]>({
  name: 'removePerson',
  weight: 1,
  enabled: (world) => guestsInside(world).length > 0,
  sample: (world) => gen(fc.constantFrom(...guestsInside(world))),
  act: async (world, person) => {
    world.traffic.someoneActed();
    world.membership.remove(person);
    await deliverMembership(world);
  },
});

const stopSpace = defineAction<SpaceWorld>({
  name: 'stopSpace',
  weight: 0.2,
  enabled: ({ membership }) => !membership.stopped(),
  act: async (world) => {
    world.traffic.someoneActed();
    world.membership.stop();
    await deliverMembership(world);
  },
});

const redeliverMembership = defineAction<SpaceWorld, [string]>({
  name: 'redeliverMembership',
  weight: 1,
  enabled: ({ kit, membership }) =>
    !kit.isServerCrashed() && membership.delivered().length > 0,
  sample: ({ membership }) =>
    gen(fc.constantFrom(...membership.delivered().map(({ id }) => id))),
  act: async (world, changeId) => {
    const change = world.membership
      .delivered()
      .find(({ id }) => id === changeId);
    if (change === undefined || world.kit.isServerCrashed()) return;
    world.traffic.someoneActed();
    await applyMembershipChange(world, change);
  },
});

const FORGERIES = [
  'another-device',
  'old-token',
  'old-claim',
  'bare-command',
  'own-seat',
] as const;
type Forgery = {
  readonly device: string;
  readonly forgery: (typeof FORGERIES)[number];
};

function forgedPayload(
  { state, person, device }: Moment,
  forgery: Forgery['forgery']
): Message {
  const command =
    forgery === 'own-seat'
      ? ApplySpaceMembership({ memberId: person, change: 'joined' })
      : ShowGameScreen({ screen: 'forged' });
  if (forgery === 'bare-command') return command;
  if (forgery === 'old-claim')
    return UseSpaceDevice({
      clientId: device,
      expectedToken: `initial:${device}`,
    });
  const control = SpaceDeviceControlAttr.controls.from(state)[person];
  return SpaceDeviceCommand({
    clientId:
      forgery === 'another-device' ? (control?.clientId ?? device) : device,
    token:
      forgery === 'old-token'
        ? `initial:${device}`
        : (control?.token ?? `initial:${device}`),
    command,
  });
}

const forgeCommand = defineAction<SpaceWorld, [Forgery]>({
  name: 'forgeCommand',
  weight: 1,
  enabled: (world) => connected(world).length > 0,
  sample: (world) =>
    gen(
      fc.record({
        device: fc.constantFrom(...connected(world)),
        forgery: fc.constantFrom(...FORGERIES),
      })
    ),
  act: (world, { device, forgery }) => {
    const client = world.kit.clients.get(device);
    if (client?.isCrashed() !== false) return;
    const moment = momentOn(world, device);
    const id = world.session.ports.createId();
    world.traffic.someoneActed();
    world.traffic.chosen(id);
    client.injectToServer({
      v: WIRE_VERSION,
      kind: 'command',
      id,
      ts: moment.now,
      payload: forgedPayload(moment, forgery),
    });
  },
});

export const SPACE_ACTIONS = [
  chooseGame,
  showScreen,
  renameSpace,
  tapCounter,
  greetAfterJoining,
  noteActivity,
  takeControl,
  continueGame,
  startTimedGame,
  joinSpace,
  leaveSpace,
  removePerson,
  stopSpace,
  redeliverMembership,
  forgeCommand,
] as const;
