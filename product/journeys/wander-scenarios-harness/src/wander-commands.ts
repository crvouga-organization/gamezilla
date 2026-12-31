import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Rng } from '@platform/test-runtime-shared/rng';
import type { Driver } from '@platform/ui-testing-shared/driver';
import type { DriverKey } from '@platform/ui-testing-shared/keys';
import { appScreenPaths } from '@product/app-shell-harness/app-screen-paths';
import type { Device } from '@product/journey-scenarios-harness/cast';
import { DEVICES } from '@product/journey-scenarios-harness/cast';
import type { JourneyCommand } from '@product/journey-scenarios-harness/commands';
import {
  reopenApp,
  shutApp,
} from '@product/journey-scenarios-harness/device-commands';
import { takeTurn } from '@product/journey-scenarios-harness/errands';
import { worldOf } from '@product/journey-scenarios-harness/journey-world';
import { ensureActor } from '@product/test-world-harness/actor-ui';
import type {
  HarnessActor,
  ProductHarness,
} from '@product/test-world-harness/harness';
import { inAHurry } from '@product/test-world-harness/harness-frame-port';
import { watchForNews } from './page-news';
import { kindOf, whatFieldsHold } from './page-reading';
import {
  isAskedToLeave,
  isCalm,
  isIdle,
  LEAVES_UNASKED,
  lookAgain,
  openDevices,
  pageOn,
  TAPS_ARE_ANSWERED,
  wanderOf,
} from './wander-world';

const ANSWERED_WITHIN_MS = 1_000;

const TEXTS = {
  'a letter': 'a',
  'a name': 'alice',
  'a sentence': 'Shall we play another one?',
  'a long text': 'a very long text '.repeat(40),
  'an emoji': 'é👩‍👩‍👧',
  'an email address': 'alice@example.com',
  'a number': '12',
  'a negative number': '-1',
  'a move': 'e4',
  blanks: '   ',
  'signs of markup': `<3 & "you" > 'me'`,
  'right to left': 'مرحبا',
} as const;

const KEYS = [
  'enter',
  'escape',
  'tab',
  'space',
  'backspace',
  'arrowUp',
  'arrowDown',
  'arrowLeft',
  'arrowRight',
  'commandPalette',
] as const satisfies readonly DriverKey[];

const SIZES = {
  'a small phone': { width: 320, height: 568 },
  'a phone': { width: 390, height: 844 },
  'a tablet': { width: 820, height: 1180 },
  'a laptop': { width: 1440, height: 900 },
} as const;

const NOWHERE = '/nowhere';

const PLACES_ACROSS = 8;
const PLACES = Array.from(
  { length: PLACES_ACROSS * PLACES_ACROSS },
  (_place, index) =>
    `${String(index % PLACES_ACROSS)} ${String(Math.floor(index / PLACES_ACROSS))}`
);

type Hand = {
  readonly s: ProductHarness;
  readonly device: Device;
  readonly actor: HarnessActor;
  readonly ui: Driver;
};

function handOn(s: ProductHarness, device: Device): Hand {
  const actor = (): HarnessActor => present(s.actors.get(device), device);
  return {
    s,
    device,
    get actor() {
      return actor();
    },
    get ui() {
      return actor().ui;
    },
  };
}

type Option = readonly [Device, ...string[]];

type Choice = readonly string[];

type Gesture = {
  readonly name: string;
  readonly weight: number;
  readonly on?: (s: ProductHarness) => readonly Device[];
  readonly offers: (
    s: ProductHarness,
    device: Device
  ) => Promise<readonly Choice[]> | readonly Choice[];
  readonly make: (hand: Hand, ...args: readonly string[]) => Promise<void>;
};

const tries = new Map<string, number>();

async function kindsOf(
  s: ProductHarness,
  options: readonly Option[]
): Promise<readonly string[]> {
  const screens = new Map<Device, string>();
  const open = openDevices(s);
  for (const device of new Set(options.map(([where]) => where)))
    if (open.includes(device))
      screens.set(device, (await pageOn(s, device)).screen);
  return options.map(([device, ...args]) =>
    kindOf([screens.get(device) ?? 'closed', ...args].join(' '))
  );
}

function leastTried(kinds: readonly string[], rng: Rng): number {
  const alike = new Map<string, number>();
  for (const kind of kinds) alike.set(kind, (alike.get(kind) ?? 0) + 1);
  const weights = kinds.map((kind) => {
    const crowd = (1 + (tries.get(kind) ?? 0)) * (alike.get(kind) ?? 1);
    assert.positive(crowd, 'how often this kind was tried and is offered');
    return 1 / crowd;
  });
  let left = rng.next() * weights.reduce((sum, weight) => sum + weight, 0);
  return weights.findIndex((weight) => {
    left -= weight;
    return left < 0;
  });
}

async function watchingWhetherToLeave(
  { s, device }: Hand,
  act: () => Promise<void>
): Promise<void> {
  if (!openDevices(s).includes(device)) {
    await act();
    return;
  }
  const { screen, path } = await pageOn(s, device);
  const wasIdle = await isIdle(s, device);
  await act();
  if (!wasIdle || !isAskedToLeave(s, device)) return;
  wanderOf(s).offences.push({
    rule: LEAVES_UNASKED,
    what: `${screen} lets the browser ask whether to leave`,
    shown: `${device} at ${path} had nothing else under way`,
  });
}

function gesture({
  name,
  weight,
  on = openDevices,
  offers,
  make,
}: Gesture): JourneyCommand {
  const everywhere = async (s: ProductHarness): Promise<readonly Option[]> => {
    const options: Option[] = [];
    for (const device of on(s))
      for (const choice of await offers(s, device))
        options.push([device, ...choice]);
    return options;
  };
  const isOffered = async (s: ProductHarness, [device, ...args]: Option) =>
    on(s).includes(device) &&
    (await offers(s, device)).some(
      (choice) => choice.join('\n') === args.join('\n')
    );
  const action = defineAction<ProductHarness, [Device, ...string[]]>({
    name,
    weight,
    enabled: async (s) => (await everywhere(s)).length > 0,
    sample: async (s) => {
      const options = await everywhere(s);
      const kinds = await kindsOf(s, options);
      return (rng) => {
        const option = options.at(leastTried(kinds, rng));
        const [device, ...args] = present(option, `an option to ${name}`);
        return [device, ...args];
      };
    },
    act: (s, device, ...args) =>
      takeTurn(s, name, async () => {
        lookAgain(s);
        const option: Option = [device, ...args];
        if (!(await isOffered(s, option))) return;
        const [kind = name] = await kindsOf(s, [option]);
        tries.set(kind, (tries.get(kind) ?? 0) + 1);
        const hand = handOn(s, device);
        await watchingWhetherToLeave(hand, () => make(hand, ...args));
        lookAgain(s);
      }),
  });
  return { ...action, leadsTo: [] };
}

const each = (values: readonly string[]): readonly Choice[] =>
  values.map((value) => [value]);

const controlsOn: Gesture['offers'] = async (s, device) =>
  each((await pageOn(s, device)).controls);

async function elsewhere({ actor }: Hand): Promise<string> {
  return JSON.stringify([
    whatFieldsHold(),
    await actor.currentPath(),
    await actor.externalPage.currentUrl(),
    await actor.device.clipboardWrites(),
  ]);
}

async function isAnswered(hand: Hand, testId: string): Promise<boolean> {
  const { session } = hand.s;
  await hand.ui.activate?.();
  const before = await elsewhere(hand);
  const hasMoved = async () => (await elsewhere(hand)) !== before;
  const news = watchForNews();
  try {
    await hand.ui.get(testId).tap();
    if (news.take().size > 0 || (await hasMoved())) return true;
    await session.advanceTime(ANSWERED_WITHIN_MS);
    const changes = news.take();
    if (news.hasSpoken() || (await hasMoved())) return true;
    if (changes.size === 0) return false;
    await session.advanceTime(ANSWERED_WITHIN_MS);
    const goesOnAnyway = news.take();
    return !changes.isSubsetOf(goesOnAnyway);
  } finally {
    news.stop();
  }
}

async function tapOnce(hand: Hand, testId: string): Promise<void> {
  const { s, device } = hand;
  const { screen, path, quiet } = await pageOn(s, device);
  const isJudged =
    !quiet.includes(testId) &&
    isCalm(s, device) &&
    worldOf(s).hands.waiting <= 1;
  if ((await isAnswered(hand, testId)) || !isJudged) return;
  wanderOf(s).offences.push({
    rule: TAPS_ARE_ANSWERED,
    what: `on ${screen}, ${kindOf(testId)} does nothing`,
    shown: `${device} tapped ${testId} at ${path}`,
  });
}

const tap = gesture({
  name: 'tap',
  weight: 24,
  offers: controlsOn,
  make: (hand, testId = '') => tapOnce(hand, testId),
});

const tapTwice = gesture({
  name: 'tapTwice',
  weight: 2,
  offers: controlsOn,
  make: async ({ s, device, ui }, testId = '') => {
    await ui.get(testId).tap();
    lookAgain(s);
    const { controls } = await pageOn(s, device);
    if (controls.includes(testId)) await ui.get(testId).tap();
  },
});

const NEIGHBOURS = [0, 1, 2, 5, 12, 29] as const;

const tapTwoAtOnce = gesture({
  name: 'tapTwoAtOnce',
  weight: 3,
  offers: async (s, device) => {
    const { controls } = await pageOn(s, device);
    const pairs = controls.flatMap((first, index) =>
      NEIGHBOURS.map((away) => {
        assert.positive(controls.length, 'controls to tap');
        const second = controls[(index + away) % controls.length] ?? first;
        return [first, second].join('\n');
      })
    );
    return [...new Set(pairs)].map((pair) => pair.split('\n'));
  },
  make: async ({ s, device, ui }, first = '', second = '') => {
    await ui.get(first).tap();
    lookAgain(s);
    await inAHurry(s.harness.scheduler, async () => {
      const { controls } = await pageOn(s, device);
      if (controls.includes(second)) await ui.get(second).tap();
    });
  },
});

const touchBoard = gesture({
  name: 'touchBoard',
  weight: 12,
  offers: async (s, device) =>
    (await pageOn(s, device)).boards.flatMap((board) =>
      PLACES.map((place) => [board, place])
    ),
  make: async ({ ui }, board = '', place = '') => {
    const [column = 0, row = 0] = place.split(' ').map(Number);
    await ui.get(board).tapAt({
      xRatio: (column + 0.5) / PLACES_ACROSS,
      yRatio: (row + 0.5) / PLACES_ACROSS,
    });
  },
});

const type = gesture({
  name: 'type',
  weight: 6,
  offers: async (s, device) =>
    (await pageOn(s, device)).fields.flatMap((field) =>
      Object.keys(TEXTS).map((text) => [field, text])
    ),
  make: async ({ ui }, field = '', name = '') => {
    const text = Object.entries(TEXTS).find(([known]) => known === name)?.[1];
    const node = ui.get(field);
    await node.clear();
    await node.input(present(text, name));
  },
});

const press = gesture({
  name: 'press',
  weight: 2,
  offers: () => each(KEYS),
  make: ({ ui }, name = '') =>
    ui.key(
      present(
        KEYS.find((key) => key === name),
        name
      )
    ),
});

const goBack = gesture({
  name: 'goBack',
  weight: 2,
  offers: () => each(['']),
  make: ({ actor }) => actor.goBack(),
});

function knownPlaces(s: ProductHarness): readonly string[] {
  return [...new Set([...appScreenPaths(), ...wanderOf(s).places, NOWHERE])];
}

const openPage = gesture({
  name: 'openPage',
  weight: 3,
  offers: (s) => each(knownPlaces(s)),
  make: ({ actor }, path = '') => actor.openLink(path),
});

const resize = gesture({
  name: 'resize',
  weight: 1,
  offers: () => each(Object.keys(SIZES)),
  make: ({ actor }, name = '') => {
    const size = Object.entries(SIZES).find(([known]) => known === name)?.[1];
    return actor.setViewport(present(size, name));
  },
});

const reload = gesture({
  name: 'reload',
  weight: 1,
  offers: () => each(['']),
  make: async ({ s, device, actor }) => {
    const path = await actor.currentPath();
    await shutApp(s, device);
    await ensureActor(s, device, path);
  },
});

const leave = gesture({
  name: 'leave',
  weight: 1,
  offers: () => each(['']),
  make: async ({ s, device }) => {
    await shutApp(s, device);
    worldOf(s).model.devices[device].app = 'closed';
  },
});

const enter = gesture({
  name: 'enter',
  weight: 2,
  on: (s) => {
    const { devices } = worldOf(s).model;
    return DEVICES.filter(
      (device) => !['open', 'away'].includes(devices[device].app)
    );
  },
  offers: (s) => each(knownPlaces(s)),
  make: ({ s, device }, path = '/') => reopenApp(s, worldOf(s), device, path),
});

export const WANDER_COMMANDS: readonly JourneyCommand[] = [
  tap,
  tapTwice,
  tapTwoAtOnce,
  touchBoard,
  type,
  press,
  goBack,
  openPage,
  resize,
  reload,
  leave,
  enter,
];

export function isWanderArgument(value: JsonValue): boolean {
  return typeof value === 'string';
}
