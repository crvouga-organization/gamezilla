import { present } from '@platform/assert-shared/present';
import {
  leaveSpace,
  reopenSpaceLink,
  returnToLobby,
  startSpace,
  startSpaceForOutcome,
  stopSpace,
} from '@product/spaces-harness/space-actions';
import { controlHere } from '@product/spaces-harness/space-device-control-ui';
import { joinSpaceFromLink } from '@product/spaces-harness/space-link';
import {
  closeSpaceShare,
  removePersonFromSpace,
} from '@product/spaces-harness/space-removal-actions';
import { spaceScreenOf } from '@product/spaces-harness/space-screen-read';
import {
  hostingLimitShown,
  readSpaceLink,
  serverKnowsSpace,
  spaceHostOfflineShown,
} from '@product/spaces-harness/spaces-ui-reads';
import { shownSpaceLink } from '@product/spaces-harness/take-space-link';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, pollUntil } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { deviceMemberIdOf } from '@product/test-world-harness/identity';
import type { Begun } from './belief';
import { begun, createBelief } from './belief';
import type { Device, Member } from './cast';
import { DEVICES } from './cast';
import { could, defineChoice, is, perform } from './commands';
import { carryOut, goInside, Refusal } from './errands';
import type { JourneyModel, SpaceFacts } from './journey-model';
import { devicesOf, isKnownOn, memberHere, visitorOf } from './journey-model';
import type { JourneyWorld } from './journey-world';
import { isDisturbed, isHosting, isOnline } from './journey-world';

const INSIDE_WITHIN_MS = 10_000;
const REMOVED_WITHIN_MS = 15_000;

async function requireInside(
  s: ProductHarness,
  device: Device,
  link: string,
  shown: string
): Promise<void> {
  await pollUntil(
    s,
    async () => {
      if ((await shownSpaceLink(s, device)) !== link) return null;
      const screen = await spaceScreenOf(s, device);
      return screen === 'space' || screen === 'viewingPresence' ? true : null;
    },
    {
      maxMs: INSIDE_WITHIN_MS,
      description: `${device} inside ${link}, after the link showed ${shown}`,
    }
  );
}

export function hosts(
  { spaces }: JourneyModel,
  member: Member
): readonly SpaceFacts[] {
  return spaces.filter(
    ({ host, status }) => host === member && could(status, 'open')
  );
}

function idleDevices(world: JourneyWorld): readonly Device[] {
  return DEVICES.filter(
    (device) =>
      world.model.devices[device].at === null &&
      memberHere(world.model, device) !== null &&
      isOnline(world, device)
  );
}

function openedSpace(
  model: JourneyModel,
  opened: Pick<SpaceFacts, 'link' | 'host' | 'hostDevice'>
): SpaceFacts {
  const space: SpaceFacts = {
    ...opened,
    openOn: new Set([opened.hostDevice]),
    server: { heardOfIt: false },
    status: createBelief<'open' | 'stopped', 'stop'>('open', () => ['stopped']),
    visitors: new Map(),
    table: { game: null, puzzles: null },
  };
  model.spaces.push(space);
  return space;
}

type WayIn = {
  readonly doing: string;
  readonly offered: boolean;
  readonly gesture: () => Promise<void>;
};

export async function openOwnSpaceOn(
  s: ProductHarness,
  world: JourneyWorld,
  device: Device,
  { doing, offered, gesture }: WayIn
): Promise<void> {
  const { model } = world;
  const host = present(memberHere(model, device), `the person on ${device}`);
  const opened: { link: string | null; space: SpaceFacts | null } = {
    link: null,
    space: null,
  };
  await carryOut(s, {
    device,
    doing,
    offered,
    effects: [
      {
        finish: () => {
          if (opened.space !== null) opened.space.server.heardOfIt = true;
        },
        refuse: () => undefined,
        decide: () => undefined,
      },
    ],
    gesture: async () => {
      await gesture();
      opened.link = await readSpaceLink(s, device);
      if (opened.link === null) throw new Error('the space has no link');
    },
    done: () => {
      const link = present(opened.link, 'the link of the space');
      model.devices[device].app = 'open';
      opened.space =
        model.spaces.find((space) => space.link === link) ??
        openedSpace(model, { link, host, hostDevice: device });
      goInside(model, device, opened.space);
    },
  });
}

export function startSpaceOn(
  s: ProductHarness,
  world: JourneyWorld,
  device: Device
): Promise<void> {
  return openOwnSpaceOn(s, world, device, {
    doing: 'starting a space',
    offered: true,
    gesture: () => perform(startSpace, s, device),
  });
}

const start = defineChoice<[Device]>({
  name: 'startSpace',
  weight: 2,
  leadsTo: ['joinSpace', 'stopSpace', 'stepOutOfSpace', 'openPuzzles'],
  options: (world) =>
    idleDevices(world)
      .filter((device) => {
        const member = memberHere(world.model, device);
        return member !== null && hosts(world.model, member).length === 0;
      })
      .map((device): [Device] => [device]),
  act: startSpaceOn,
});

export async function spaceReachedServer(
  s: ProductHarness,
  world: JourneyWorld,
  space: SpaceFacts
): Promise<boolean> {
  if (!space.server.heardOfIt) return false;
  if (!world.slowPhones.has(space.hostDevice)) return true;
  return serverKnowsSpace(s, space.link);
}

const startAnother = defineChoice<[Device]>({
  name: 'startAnotherSpace',
  weight: 8,
  options: (world) =>
    idleDevices(world)
      .filter((device) => {
        const member = memberHere(world.model, device);
        return (
          member !== null &&
          hosts(world.model, member).some(
            (space) => is(space.status, 'open') && isKnownOn(space, device)
          )
        );
      })
      .map((device): [Device] => [device]),
  act: async (s, world, device) => {
    const member = memberHere(world.model, device);
    const openSpaces =
      member === null
        ? []
        : hosts(world.model, member).filter((space) =>
            is(space.status, 'open')
          );
    const knownHere = await Promise.all(
      openSpaces.map(
        async (space) =>
          device === space.hostDevice ||
          (await spaceReachedServer(s, world, space))
      )
    );
    await carryOut(s, {
      device,
      doing: 'starting a second space on a free plan',
      offered: knownHere.some(Boolean),
      effects: [],
      gesture: async () => {
        await perform(startSpaceForOutcome, s, device);
        if (!(await hostingLimitShown(s, device)))
          throw new Error('a second space was not refused');
        await perform(returnToLobby, s, device);
      },
    });
  },
});

export async function joinSpaceOn(
  s: ProductHarness,
  world: JourneyWorld,
  device: Device,
  space: SpaceFacts
): Promise<void> {
  const member = present(
    memberHere(world.model, device),
    `the person on ${device}`
  );
  const wasOutside = !could(visitorOf(space, member), 'in');
  const reached = await spaceReachedServer(s, world, space);
  await carryOut(s, {
    device,
    doing: `joining the space of ${space.host}`,
    offered: is(space.status, 'open') && reached && isHosting(world, space),
    effects: [begun(visitorOf(space, member), 'join')],
    gesture: async () => {
      const { opened, afterJoin } = await joinSpaceFromLink(
        s,
        device,
        space.link,
        'observe'
      );
      await requireInside(s, device, space.link, afterJoin ?? opened);
      if (wasOutside && opened === Handles.spaceActive)
        throw new Refusal(
          'the page still showed the space that this person is no longer in',
          true
        );
    },
    done: () => {
      world.model.devices[device].app = 'open';
      goInside(world.model, device, space);
    },
  });
}

const join = defineChoice<[Device, number]>({
  name: 'joinSpace',
  weight: 4,
  leadsTo: ['leaveSpace', 'removeFromSpace', 'startGame'],
  options: (world) =>
    idleDevices(world).flatMap((device) =>
      world.model.spaces.flatMap((space, index): [Device, number][] => {
        const member = memberHere(world.model, device);
        const open = could(space.status, 'open');
        return member !== null && member !== space.host && open
          ? [[device, index]]
          : [];
      })
    ),
  act: (s, world, device, index) =>
    joinSpaceOn(
      s,
      world,
      device,
      present(world.model.spaces[index], 'the space to join')
    ),
});

function gameEndsFor(space: SpaceFacts, member: Member): readonly Begun[] {
  const { game } = space.table;
  if (game === null) return [];
  if (game.players.first === member)
    return [begun(game.progress, { kind: 'depart', by: 'first' })];
  return game.players.second === member
    ? [begun(game.progress, { kind: 'depart', by: 'second' })]
    : [];
}

type Presence = {
  readonly device: Device;
  readonly member: Member;
  readonly space: SpaceFacts;
};

function placed(
  { model }: JourneyWorld,
  place: 'at' | 'door'
): readonly Presence[] {
  return DEVICES.flatMap((device) => {
    const space = model.devices[device][place];
    const member = memberHere(model, device);
    return space === null || member === null ? [] : [{ device, member, space }];
  });
}

function presences(world: JourneyWorld): readonly Presence[] {
  return placed(world, 'at');
}

function insideOrAtTheDoor(world: JourneyWorld): readonly Presence[] {
  return [...presences(world), ...placed(world, 'door')];
}

function wayOut(model: JourneyModel, space: SpaceFacts, member: Member): void {
  for (const device of devicesOf(model, member)) {
    space.openOn.delete(device);
    const facts = model.devices[device];
    if (facts.at === space) facts.at = null;
    if (facts.door === space) facts.door = null;
  }
}

const leave = defineChoice<[Device]>({
  name: 'leaveSpace',
  weight: 2,
  options: (world) =>
    insideOrAtTheDoor(world)
      .filter(({ member, space }) => member !== space.host)
      .map(({ device }): [Device] => [device]),
  act: async (s, world, device) => {
    const here = insideOrAtTheDoor(world).find((one) => one.device === device);
    if (here === undefined) return;
    const { member, space } = here;
    const showsTheWayOut =
      world.model.devices[device].at === space ||
      (!isHosting(world, space) && (await spaceHostOfflineShown(s, device)));
    await carryOut(s, {
      device,
      doing: `leaving the space of ${space.host}`,
      offered:
        showsTheWayOut &&
        is(space.status, 'open') &&
        is(visitorOf(space, member), 'in'),
      effects: [
        begun(visitorOf(space, member), 'leave'),
        ...gameEndsFor(space, member),
      ],
      gesture: async () => {
        await perform(controlHere, s, device);
        await perform(leaveSpace, s, device);
      },
      done: () => {
        wayOut(world.model, space, member);
      },
    });
  },
});

const stop = defineChoice<[Device]>({
  name: 'stopSpace',
  weight: 2,
  options: (world) =>
    presences(world)
      .filter(({ member, space }) => member === space.host)
      .map(({ device }): [Device] => [device]),
  act: async (s, world, device) => {
    const here = presences(world).find((one) => one.device === device);
    if (here === undefined) return;
    const { member, space } = here;
    await carryOut(s, {
      device,
      doing: 'stopping the space',
      offered: is(space.status, 'open'),
      effects: [begun(space.status, 'stop'), ...gameEndsFor(space, member)],
      gesture: async () => {
        await perform(controlHere, s, device);
        await perform(stopSpace, s, device);
      },
      done: () => {
        for (const other of DEVICES)
          if (world.model.devices[other].at === space)
            world.model.devices[other].at = null;
      },
    });
  },
});

const stepOut = defineChoice<[Device]>({
  name: 'stepOutOfSpace',
  weight: 3,
  leadsTo: ['returnToSpace', 'startAnotherSpace'],
  options: (world) =>
    insideOrAtTheDoor(world).map(({ device }): [Device] => [device]),
  act: async (s, world, device) => {
    const here = insideOrAtTheDoor(world).find((one) => one.device === device);
    if (here === undefined) return;
    await carryOut(s, {
      device,
      doing: 'stepping out to the lobby',
      offered: is(here.space.status, 'open') && isHosting(world, here.space),
      effects: [],
      gesture: async () => {
        await perform(returnToLobby, s, device);
      },
      done: () => {
        world.model.devices[device].at = null;
      },
    });
  },
});

const stepBack = defineChoice<[Device, number]>({
  name: 'returnToSpace',
  weight: 5,
  options: (world) =>
    idleDevices(world).flatMap((device) =>
      world.model.spaces.flatMap((space, index): [Device, number][] => {
        const member = memberHere(world.model, device);
        if (member === null || !is(space.status, 'open')) return [];
        const inside =
          member === space.host || is(visitorOf(space, member), 'in');
        return isKnownOn(space, device) && inside ? [[device, index]] : [];
      })
    ),
  act: async (s, world, device, index) => {
    const space = present(world.model.spaces[index], 'the space to return to');
    const member = memberHere(world.model, device);
    const known =
      device === space.hostDevice ||
      (await spaceReachedServer(s, world, space));
    const hostPresent = member === space.host || isHosting(world, space);
    await carryOut(s, {
      device,
      doing: `returning to the space of ${space.host}`,
      offered: is(space.status, 'open') && hostPresent && known,
      effects: [],
      gesture: async () => {
        await perform(reopenSpaceLink, s, device, space.link);
        await requireInside(s, device, space.link, Handles.spaceActive);
      },
      done: () => {
        goInside(world.model, device, space);
      },
    });
  },
});

const remove = defineChoice<[Device, Device]>({
  name: 'removeFromSpace',
  weight: 2,
  options: (world) =>
    presences(world)
      .filter(
        ({ device, member, space }) =>
          member === space.host && !isDisturbed(world, device)
      )
      .flatMap(({ device, space }) =>
        insideOrAtTheDoor(world)
          .filter(
            (other) => other.space === space && other.member !== space.host
          )
          .map((other): [Device, Device] => [device, other.device])
      ),
  act: async (s, world, device, removed) => {
    const guest = insideOrAtTheDoor(world).find(
      (one) => one.device === removed
    );
    if (guest === undefined) return;
    const { member, space } = guest;
    await carryOut(s, {
      device,
      doing: `removing ${member} from the space`,
      offered: is(space.status, 'open') && is(visitorOf(space, member), 'in'),
      effects: [
        begun(visitorOf(space, member), 'leave'),
        ...gameEndsFor(space, member),
      ],
      gesture: async () => {
        await perform(controlHere, s, device);
        const known = await deviceMemberIdOf(s, removed);
        const id = present(known, member);
        await perform(removePersonFromSpace, s, device, id);
        const ui = await actorUi(s, device);
        await ui
          .get(Handles.spaceRemoveSuccess)
          .expect.visible({ timeoutMs: REMOVED_WITHIN_MS });
        await perform(closeSpaceShare, s, device);
      },
      done: () => {
        wayOut(world.model, space, member);
      },
    });
  },
});

export const SPACE_COMMANDS = [
  start,
  startAnother,
  join,
  leave,
  stop,
  stepOut,
  stepBack,
  remove,
];
