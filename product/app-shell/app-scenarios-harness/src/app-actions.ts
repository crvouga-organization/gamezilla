import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { directFaults } from '@platform/deterministic-scenario-shared/system-definition';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Rng } from '@platform/test-runtime-shared/rng';
import type { Device } from '@product/command-contents-harness/people';
import {
  acceptsStep,
  isDevice,
} from '@product/command-scenarios-harness/accepted-steps';
import { argumentsNow } from '@product/command-scenarios-harness/envelopes';
import {
  leavesEveryRoom,
  roomSteps,
} from '@product/command-scenarios-harness/room-actions';
import {
  oneOf,
  recipeFor,
  weighted,
} from '@product/product-server-harness/arguments';
import type { Command } from '@product/product-server-harness/commands';
import { COMMANDS } from '@product/product-server-harness/commands';
import {
  exampleFrom,
  isWellFormed,
} from '@product/product-server-harness/recipes';
import { hasRight, LEAVING } from '@product/product-server-harness/rights';
import { isAim } from '@product/question-scenarios-harness/aimed-plans';
import {
  QUESTIONS,
  questionNamed,
  recipeOf,
} from '@product/question-scenarios-harness/questions';
import { changesWhatIsShown } from './aimed-changes';
import { everybodyLooks, serverWorksInBackground } from './app-checkpoints';
import type { AppWorld, Phone, Running } from './app-world';
import {
  answered,
  appOn,
  closeApp,
  giveErrand,
  lookAtServer,
  openScreen,
  phoneOf,
  runningPhones,
} from './app-world';

const everyPhone = ({ apps }: AppWorld): readonly Phone[] => [
  ...apps.phones.values(),
];

const phonesWhere =
  (isIt: (phone: Phone) => boolean) =>
  (world: AppWorld): readonly Phone[] =>
    everyPhone(world).filter(isIt);

type OnPhone = (world: AppWorld, phone: Phone) => void | Promise<void>;

function onPhone(
  name: string,
  weight: number,
  isIt: (phone: Phone) => boolean,
  act: OnPhone
): CatalogAction<AppWorld> {
  const among = phonesWhere(isIt);
  return defineAction<AppWorld, [string]>({
    name,
    weight,
    enabled: (world) => among(world).length > 0,
    sample: (world) => (rng) => [oneOf(rng, among(world)).device.name],
    act: async (world, device) => {
      const phone = phoneOf(world, device);
      if (isIt(phone)) await act(world, phone);
    },
  });
}

const isOpen = (phone: Phone): phone is Running => phone.app !== null;

const opensApp = onPhone(
  'opensApp',
  14,
  (phone) => !isOpen(phone),
  async (world, phone) => {
    await appOn(world, phone);
  }
);

const closesApp = onPhone('closesApp', 4, isOpen, async (world, phone) => {
  world.apps.memory.stops += 1;
  closeApp(phone);
  await leavesEveryRoom(world, phone.device);
});

const goesOffline = onPhone(
  'losesTheNetwork',
  5,
  ({ isOnline }) => isOnline,
  async (world, phone) => {
    world.apps.memory.outages += 1;
    phone.isOnline = false;
    phone.app?.link.goDown();
    await leavesEveryRoom(world, phone.device);
  }
);

const comesOnline = (phone: Phone): void => {
  phone.isOnline = true;
  phone.app?.link.comeUp();
};

const findsTheNetwork = onPhone(
  'findsTheNetwork',
  12,
  ({ isOnline }) => !isOnline,
  (_world, phone) => comesOnline(phone)
);

const losesItsSocket = onPhone(
  'losesItsSocket',
  4,
  (phone) => isOpen(phone) && phone.app.link.isLive(),
  ({ apps }, phone) => {
    apps.memory.breaks += 1;
    phone.app?.link.breakSockets();
  }
);

const answerIsLostOnTheWay = onPhone(
  'answerIsLostOnTheWay',
  4,
  (phone) => isOpen(phone) && phone.isOnline,
  (_world, phone) => phone.app?.link.loseNextAnswer()
);

const goesToTheBackground = onPhone(
  'goesToTheBackground',
  4,
  (phone) => isOpen(phone) && phone.isShown,
  ({ apps }, phone) => {
    apps.memory.hides += 1;
    phone.isShown = false;
    phone.app?.show(false);
  }
);

const comesForward = (phone: Phone): void => {
  if (phone.isShown) return;
  phone.isShown = true;
  phone.app?.show(true);
};

const comesToTheFront = onPhone(
  'comesToTheFront',
  12,
  (phone) => isOpen(phone) && !phone.isShown,
  (_world, phone) => comesForward(phone)
);

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const CLOCK_ERRORS_MS = [
  -400 * DAY_MS,
  -DAY_MS,
  -HOUR_MS,
  -2 * MINUTE_MS,
  -3 * SECOND_MS,
  3 * SECOND_MS,
  2 * MINUTE_MS,
  HOUR_MS,
  DAY_MS,
  400 * DAY_MS,
] as const;

const once = (
  name: string,
  trouble: 'isHubAway' | 'isDatabaseAway'
): CatalogAction<AppWorld> =>
  defineAction<AppWorld>({
    name,
    weight: 4,
    enabled: ({ apps }) => !apps.memory[trouble],
    act: ({ apps }) => {
      apps.memory[trouble] = true;
    },
  });

const nextNoticeFindsNoHub = once('nextNoticeFindsNoHub', 'isHubAway');

const hubFindsNoDatabase = once('hubFindsNoDatabase', 'isDatabaseAway');

const clockIsWrong = defineAction<AppWorld, [string, number]>({
  name: 'clockIsWrong',
  weight: 4,
  sample: (world) => (rng) => [
    oneOf(rng, everyPhone(world)).device.name,
    oneOf(rng, CLOCK_ERRORS_MS),
  ],
  act: (world, device, offByMs) => {
    world.apps.memory.clockChanges += 1;
    phoneOf(world, device).clockIsOffByMs = offByMs;
  },
});

function argumentsOn(
  world: AppWorld,
  device: Device,
  recipe: JsonValue
): JsonValue {
  lookAtServer(world);
  return argumentsNow(world, device, recipe);
}

function mostlyOpen(
  world: AppWorld,
  isIt: (phone: Phone) => boolean,
  rng: Rng
): string {
  const right = everyPhone(world).filter(isIt);
  const open = right.filter(isOpen);
  return weighted(rng, [
    [open.length > 0 ? 80 : 0, () => oneOf(rng, open)],
    [right.length > 0 ? 12 : 0, () => oneOf(rng, right)],
    [4, () => oneOf(rng, everyPhone(world))],
  ]).device.name;
}

const SHARE_WITHOUT_NEWS = 4;
const ON_SCREENS = [...QUESTIONS.values()].filter(
  ({ takesArguments, isComputed }) => takesArguments || isComputed
);

const opensScreen = defineAction<AppWorld, [string, string, JsonValue]>({
  name: 'opensScreen',
  weight: 50,
  sample: (world) => (rng) => {
    const question = weighted(
      rng,
      ON_SCREENS.map((one) => [
        one.hearsOfNewRows ? 1 : SHARE_WITHOUT_NEWS,
        () => one,
      ])
    );
    return [
      mostlyOpen(world, () => true, rng),
      question.name,
      recipeOf(question, rng),
    ];
  },
  act: async (world, device, question, recipe) => {
    const phone = phoneOf(world, device);
    const params = argumentsOn(world, phone.device, recipe);
    if (questionNamed(question).isValid(params))
      await openScreen(world, phone, { question, params });
  },
});

const screensOpen = (world: AppWorld): readonly Running[] =>
  runningPhones(world).filter(({ screens }) => screens.size > 0);

const leavesScreen = defineAction<AppWorld, [string, number]>({
  name: 'leavesScreen',
  weight: 4,
  enabled: (world) => screensOpen(world).length > 0,
  sample: (world) => (rng) => {
    const { device, screens } = oneOf(rng, screensOpen(world));
    return [device.name, Math.floor(rng.next() * screens.size)];
  },
  act: (world, device, index) => {
    const { screens } = phoneOf(world, device);
    const [key] = [...screens.keys()].slice(index % Math.max(1, screens.size));
    if (key === undefined) return;
    screens.get(key)?.leave();
    screens.delete(key);
  },
});

const givenIn = (command: Command) =>
  defineAction<AppWorld, [string, JsonValue]>({
    name: command.name,
    sample: (world) => (rng) => [
      mostlyOpen(world, ({ device }) => hasRight(device, command.name), rng),
      recipeFor(command, rng),
    ],
    act: async (world, device, recipe) => {
      const phone = phoneOf(world, device);
      const args = argumentsOn(world, phone.device, recipe);
      await giveErrand(world, phone, { name: command.name, args });
    },
  });

const GIVEN = [...COMMANDS.values()].filter(({ name }) => name !== LEAVING);

const ROOMS = roomSteps<AppWorld>({
  perform: async (world, device, { name, recipe }) => {
    const args = argumentsOn(world, device, recipe);
    await answered(
      world,
      await giveErrand(world, phoneOf(world, device.name), { name, args })
    );
    lookAtServer(world);
  },
  inReach: (world) =>
    runningPhones(world)
      .filter(({ isOnline }) => isOnline)
      .map(({ device }) => device),
  look: lookAtServer,
});

const serverWorks = defineAction<AppWorld>({
  name: 'serverWorksInBackground',
  weight: 4,
  act: serverWorksInBackground,
});

const everybodyWaits = defineAction<AppWorld>({
  name: 'everybodyWaits',
  weight: 7,
  enabled: (world) => runningPhones(world).length > 0,
  act: everybodyLooks,
});

export async function everybodyComesBack(world: AppWorld): Promise<void> {
  for (const phone of everyPhone(world)) {
    if (!phone.wasOpened) continue;
    comesOnline(phone);
    const visited = [...phone.visited.values()];
    await appOn(world, phone);
    comesForward(phone);
    for (const asked of visited) await openScreen(world, phone, asked);
  }
}

export const APP_ACTIONS: readonly CatalogAction<AppWorld>[] = [
  opensApp,
  closesApp,
  opensScreen,
  leavesScreen,
  ...GIVEN.map(givenIn),
  ...Object.values(ROOMS),
  changesWhatIsShown,
  goesOffline,
  findsTheNetwork,
  losesItsSocket,
  answerIsLostOnTheWay,
  goesToTheBackground,
  comesToTheFront,
  clockIsWrong,
  nextNoticeFindsNoHub,
  hubFindsNoDatabase,
  serverWorks,
  everybodyWaits,
];

const namesOf = (phones: readonly Phone[]): readonly (readonly string[])[] =>
  phones.map(({ device }) => [device.name]);

export const watchPhones = directFaults((world: AppWorld) => {
  const { memory } = world.apps;
  const open = runningPhones(world);
  return {
    closesApp: { choices: namesOf(open), evidence: memory.stops },
    losesTheNetwork: {
      choices: namesOf(open.filter(({ isOnline }) => isOnline)),
      evidence: memory.outages,
    },
    losesItsSocket: {
      choices: namesOf(open.filter(({ app }) => app.link.isLive())),
      evidence: memory.breaks,
    },
    goesToTheBackground: {
      choices: namesOf(open.filter(({ isShown }) => isShown)),
      evidence: memory.hides,
    },
    clockIsWrong: {
      choices: everyPhone(world).flatMap(({ device }) =>
        CLOCK_ERRORS_MS.map((offByMs) => [device.name, offByMs])
      ),
      evidence: memory.clockChanges,
    },
  };
});

const NAMES_A_DEVICE: ReadonlySet<string> = new Set([
  'opensApp',
  'closesApp',
  'losesTheNetwork',
  'findsTheNetwork',
  'losesItsSocket',
  'answerIsLostOnTheWay',
  'goesToTheBackground',
  'comesToTheFront',
]);

const isWhole = (value: JsonValue | undefined): value is number =>
  typeof value === 'number' && Number.isInteger(value);

const isCount = (value: JsonValue | undefined): boolean =>
  isWhole(value) && value >= 0;

function isUsualScreen({ args }: ScenarioStep): boolean {
  const [device, name, recipe = null] = args;
  return (
    isDevice(device) &&
    typeof name === 'string' &&
    QUESTIONS.has(name) &&
    isWellFormed(recipe) &&
    questionNamed(name).isValid(exampleFrom(recipe))
  );
}

const ACCEPTS: ReadonlyMap<string, (step: ScenarioStep) => boolean> = new Map([
  [LEAVING, () => false],
  [opensScreen.name, isUsualScreen],
  [leavesScreen.name, ({ args }) => isDevice(args[0]) && isCount(args[1])],
  [changesWhatIsShown.name, isAim],
  [clockIsWrong.name, ({ args }) => isDevice(args[0]) && isWhole(args[1])],
]);

export function acceptsAppStep(step: ScenarioStep): boolean {
  const { action, args } = step;
  if (NAMES_A_DEVICE.has(action)) return isDevice(args[0]);
  return (ACCEPTS.get(action) ?? acceptsStep)(step);
}
