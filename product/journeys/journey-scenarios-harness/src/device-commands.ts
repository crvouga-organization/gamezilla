import { present } from '@platform/assert-shared/present';
import {
  moveOnToNextPuzzle,
  openPuzzleFeed,
  skipGamePuzzle,
} from '@product/game-session-harness/puzzle-screen';
import { openInbox } from '@product/notifications-harness/notifications-actions';
import { searchUsername } from '@product/search-harness/search-actions';
import { controlHere } from '@product/spaces-harness/space-device-control-ui';
import { closeApp as closeAppOn } from '@product/test-world-harness/actions';
import { ensureActor } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  backToTabs,
  openSettings,
} from '@product/test-world-harness/shell-actions';
import type { Device, Person } from './cast';
import { DEVICES, PEOPLE } from './cast';
import { defineCommand, is, perform } from './commands';
import { carryOut, isAboutTheMachine, seeWhereItIs } from './errands';
import type { SpaceFacts } from './journey-model';
import { memberHere, personOn } from './journey-model';
import type { JourneyWorld } from './journey-world';
import { isDisturbed, isOnline } from './journey-world';
import { PUZZLE_GAMES } from './playable-games';

function devicesThatAre(
  { model }: JourneyWorld,
  app: 'open' | 'closed'
): [Device][] {
  return DEVICES.filter((device) => model.devices[device].app === app).map(
    (device): [Device] => [device]
  );
}

export async function shutApp(
  s: ProductHarness,
  device: Device
): Promise<void> {
  try {
    await perform(closeAppOn, s, device);
  } catch (error) {
    if (!isAboutTheMachine(error)) throw error;
  }
}

export async function reopenApp(
  s: ProductHarness,
  world: JourneyWorld,
  device: Device,
  path?: string
): Promise<void> {
  world.model.devices[device].app = 'open';
  await ensureActor(s, device, path);
  await seeWhereItIs(s, world, device);
}

const reloadApp = defineCommand<[Device]>({
  name: 'reloadApp',
  options: (world) => devicesThatAre(world, 'open'),
  act: (s, world, device) =>
    carryOut(s, {
      device,
      doing: 'reloading the app',
      offered: true,
      effects: [],
      gesture: async () => {
        await shutApp(s, device);
        await reopenApp(s, world, device);
      },
    }),
});

const closeApp = defineCommand<[Device]>({
  name: 'closeApp',
  leadsTo: ['openApp'],
  options: (world) => devicesThatAre(world, 'open'),
  act: (s, { model }, device) =>
    carryOut(s, {
      device,
      doing: 'closing the app',
      offered: true,
      effects: [],
      gesture: () => shutApp(s, device),
      done: () => {
        model.devices[device].app = 'closed';
        model.devices[device].at = null;
      },
    }),
});

const openApp = defineCommand<[Device]>({
  name: 'openApp',
  weight: 5,
  options: (world) => devicesThatAre(world, 'closed'),
  act: (s, world, device) =>
    carryOut(s, {
      device,
      doing: 'opening the app again',
      offered: true,
      effects: [],
      gesture: () => reopenApp(s, world, device),
    }),
});

function browsing(world: JourneyWorld): readonly Device[] {
  return DEVICES.filter(
    (device) =>
      world.model.devices[device].app === 'open' &&
      world.model.devices[device].at === null
  );
}

const lookAtSettings = defineCommand<[Device]>({
  name: 'lookAtSettings',
  options: (world) => browsing(world).map((device): [Device] => [device]),
  act: (s, _world, device) =>
    carryOut(s, {
      device,
      doing: 'looking at the settings',
      offered: true,
      effects: [],
      gesture: async () => {
        await perform(backToTabs, s, device);
        await perform(openSettings, s, device);
        await perform(backToTabs, s, device);
      },
    }),
});

const lookAtInbox = defineCommand<[Device]>({
  name: 'lookAtInbox',
  options: (world) =>
    browsing(world)
      .filter((device) => personOn(world.model, device) !== null)
      .map((device): [Device] => [device]),
  act: (s, _world, device) =>
    carryOut(s, {
      device,
      doing: 'looking at the inbox',
      offered: true,
      effects: [],
      gesture: async () => {
        await perform(backToTabs, s, device);
        await perform(openInbox, s, device);
        await perform(backToTabs, s, device);
      },
    }),
});

const searchFor = defineCommand<[Device, Person]>({
  name: 'searchFor',
  weight: 2,
  options: (world) =>
    browsing(world).flatMap((device) => {
      const person = personOn(world.model, device);
      return person === null || !isOnline(world, device)
        ? []
        : PEOPLE.filter(
            (other) => other !== person && world.model.accounts.has(other)
          ).map((other): [Device, Person] => [device, other]);
    }),
  act: (s, _world, device, other) =>
    carryOut(s, {
      device,
      doing: `searching for ${other}`,
      offered: true,
      effects: [],
      gesture: async () => {
        await perform(backToTabs, s, device);
        await perform(searchUsername, s, device, other);
      },
    }),
});

function hostedTables(
  world: JourneyWorld
): readonly { readonly device: Device; readonly space: SpaceFacts }[] {
  return DEVICES.flatMap((device) => {
    const space = world.model.devices[device].at;
    return space !== null &&
      space.table.game === null &&
      is(space.status, 'open') &&
      space.host === memberHere(world.model, device) &&
      !isDisturbed(world, device)
      ? [{ device, space }]
      : [];
  });
}

const openPuzzles = defineCommand<[Device, number]>({
  name: 'openPuzzles',
  weight: 4,
  leadsTo: ['moveOnToNextPuzzle'],
  options: (world) =>
    hostedTables(world)
      .filter(({ space }) => space.table.puzzles === null)
      .flatMap(({ device }) =>
        PUZZLE_GAMES.map((_game, index): [Device, number] => [device, index])
      ),
  act: async (s, world, device, index) => {
    const table = hostedTables(world).find((one) => one.device === device);
    if (table === undefined) return;
    const { id, label } = present(PUZZLE_GAMES[index], 'a game with puzzles');
    await carryOut(s, {
      device,
      doing: `opening ${label} puzzles`,
      offered: true,
      effects: [],
      gesture: async () => {
        await perform(controlHere, s, device);
        await perform(openPuzzleFeed, s, device, id);
      },
      done: () => {
        table.space.table.puzzles = device;
      },
    });
  },
});

const moveOn = defineCommand<[Device]>({
  name: 'moveOnToNextPuzzle',
  weight: 6,
  options: (world) =>
    hostedTables(world)
      .filter(({ device, space }) => space.table.puzzles === device)
      .map(({ device }): [Device] => [device]),
  act: (s, _world, device) =>
    carryOut(s, {
      device,
      doing: 'moving on to the next puzzle',
      offered: true,
      effects: [],
      gesture: async () => {
        await perform(controlHere, s, device);
        await perform(skipGamePuzzle, s, device);
        await perform(moveOnToNextPuzzle, s, device);
      },
    }),
});

export const DEVICE_COMMANDS = [
  reloadApp,
  closeApp,
  openApp,
  lookAtSettings,
  lookAtInbox,
  searchFor,
  openPuzzles,
  moveOn,
];
