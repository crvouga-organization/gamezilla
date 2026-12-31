import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import type { Rng } from '@platform/test-runtime-shared/rng';
import type { Trouble } from '@product/command-contents-harness/connection';
import type { Device } from '@product/command-contents-harness/people';
import { NOBODY } from '@product/command-contents-harness/people';
import { comeBack, perform } from '@product/command-scenarios-harness/actions';
import { deviceNamed } from '@product/command-scenarios-harness/world';
import type { Manner } from '@product/product-server-harness/arguments';
import {
  between,
  mostlyEarly,
  oneOf,
} from '@product/product-server-harness/arguments';
import { aimAt, planFor } from './aimed-plans';
import type { Asked } from './questions';
import { keyOf, QUESTIONS, questionNamed, recipeOf } from './questions';
import type { AskingWorld, Reader } from './readers';
import { look, openReader } from './readers';
import { knocks } from './visits';
import type { Wish } from './wishes';
import { argumentsOn, troubleAhead } from './wishes';

const LAST_STATEMENT = 24;

const devicesInHand = ({
  point,
  gone,
  offline,
}: AskingWorld): readonly Device[] =>
  point.devices.filter(
    ({ name, person }) =>
      name !== NOBODY && !gone.has(person) && !offline.has(name)
  );

const isInHand = (world: AskingWorld, name: string): boolean =>
  devicesInHand(world).some((device) => device.name === name);

const opensApp = defineAction<AskingWorld, [string]>({
  name: 'opensApp',
  weight: 14,
  enabled: (world) => devicesInHand(world).length > 0,
  sample: (world) => (rng) => [oneOf(rng, devicesInHand(world)).name],
  act: async (world, name) => {
    if (isInHand(world, name))
      await openReader(world, deviceNamed(world, name));
  },
});

const closesApp = defineAction<AskingWorld, [string]>({
  name: 'closesApp',
  weight: 2,
  enabled: ({ asking }) => asking.readers.size > 0,
  sample:
    ({ asking }) =>
    (rng) => [oneOf(rng, [...asking.readers.keys()])],
  act: ({ asking }, name) => {
    asking.readers.delete(name);
  },
});

const MOST_WISHES = 20;

const TAKING_ARGUMENTS = [...QUESTIONS.values()].filter(
  ({ takesArguments }) => takesArguments
);

function someDevice(world: AskingWorld, rng: Rng): string {
  const open = [...world.asking.readers.keys()].filter((device) =>
    isInHand(world, device)
  );
  return open.length > 0 && rng.next() < 0.7
    ? oneOf(rng, open)
    : oneOf(rng, devicesInHand(world)).name;
}

function someWish(rng: Rng, manner: Manner): Wish {
  const question = oneOf(rng, TAKING_ARGUMENTS);
  return [question.name, recipeOf(question, rng, manner)];
}

const askedOn = (
  world: AskingWorld,
  device: Device,
  [question, recipe]: Wish
): Asked => ({ question, params: argumentsOn(world, device, recipe) });

async function asksFor(
  world: AskingWorld,
  device: string,
  wishes: readonly Wish[]
): Promise<void> {
  if (!isInHand(world, device)) return;
  const reader =
    world.asking.readers.get(device) ??
    (await openReader(world, deviceNamed(world, device)));
  const asked = new Map(
    wishes.map((wish) => {
      const one = askedOn(world, reader.device, wish);
      return [keyOf(one), one] as const;
    })
  );
  for (const [key, one] of asked)
    if (questionNamed(one.question).isValid(one.params))
      reader.open.set(key, one);
  await look(world, reader, [...asked.values()], {
    occasion: 'asks',
    trouble: troubleAhead(world),
  });
}

function askingAction(name: string, weight: number, manner: Manner) {
  return defineAction<AskingWorld, [string, ...Wish]>({
    name,
    weight,
    enabled: (world) => devicesInHand(world).length > 0,
    sample: (world) => (rng) => [
      someDevice(world, rng),
      ...someWish(rng, manner),
    ],
    act: (world, device, ...wish) => asksFor(world, device, [wish]),
  });
}

const looksAround = defineAction<AskingWorld, [string, Wish[]]>({
  name: 'looksAround',
  weight: 30,
  enabled: (world) => devicesInHand(world).length > 0,
  sample: (world) => (rng) => {
    const wishes: Wish[] = [];
    const count = between(rng, 2, MOST_WISHES);
    for (let index = 0; index < count; index += 1)
      wishes.push(someWish(rng, 'usual'));
    return [someDevice(world, rng), wishes];
  },
  act: (world, device, wishes) => asksFor(world, device, wishes),
});

const readersInHand = (world: AskingWorld): readonly Reader[] =>
  [...world.asking.readers.values()].filter(
    ({ device, open }) => open.size > 0 && isInHand(world, device.name)
  );

const asksAgain = defineAction<AskingWorld, [string, number]>({
  name: 'asksAgain',
  weight: 24,
  enabled: (world) => readersInHand(world).length > 0,
  sample: (world) => (rng) => {
    const { device, open } = oneOf(rng, readersInHand(world));
    const isLatest = rng.next() < 0.5;
    return [device.name, isLatest ? 0 : between(rng, 0, open.size - 1)];
  },
  act: async (world, name, fromTheEnd) => {
    const reader = readersInHand(world).find(
      ({ device }) => device.name === name
    );
    const open = [...(reader?.open.values() ?? [])].toReversed();
    const one = open[fromTheEnd % Math.max(1, open.length)];
    if (reader !== undefined && one !== undefined)
      await look(world, reader, [one], {
        occasion: 'asks',
        trouble: troubleAhead(world),
      });
  },
});

const changesWhatIsShown = defineAction<AskingWorld, [string, string, number]>({
  name: 'changesWhatIsShown',
  weight: 40,
  enabled: (world) => readersInHand(world).length > 0,
  sample: (world) => (rng) => {
    const { device: looker, open } = oneOf(rng, readersInHand(world));
    return [...aimAt({ looker, asked: oneOf(rng, [...open.values()]) }, rng)];
  },
  act: async (world, name, question, luck) => {
    const reader = readersInHand(world).find(
      ({ device }) => device.name === name
    );
    const asked = [...(reader?.open.values() ?? [])].findLast(
      (one) => one.question === question
    );
    if (reader === undefined || asked === undefined) return;
    const sight = { looker: reader.device, asked };
    for (const { device, args, ...command } of await planFor(
      world,
      sight,
      luck
    ))
      await perform(world, device, {
        ...command,
        recipe: args,
        isModified: false,
      });
  },
});

const comesBack = defineAction<AskingWorld, [string]>({
  name: 'comesBack',
  weight: 24,
  enabled: ({ offline }) => offline.size > 0,
  sample:
    ({ offline }) =>
    (rng) => [oneOf(rng, [...offline.keys()])],
  act: async (world, name) => {
    const wasOffline = world.offline.has(name);
    await comeBack(world, name);
    if (wasOffline && world.asking.readers.has(name) && isInHand(world, name))
      await openReader(world, deviceNamed(world, name));
  },
});

export function troublesOfQuestions<S>(
  memoryOf: (world: S) => { next: Trouble }
): readonly CatalogAction<S>[] {
  const next = (
    name: string,
    kind: 'worker stops' | 'statement takes too long'
  ) =>
    defineAction<S, [number]>({
      name,
      weight: 3,
      enabled: (world) => memoryOf(world).next.kind === 'none',
      sample: () => (rng) => [mostlyEarly(rng, LAST_STATEMENT)],
      act: (world, at) => {
        memoryOf(world).next = { kind, at };
      },
    });
  return [
    next('nextQuestionTakesTooLong', 'statement takes too long'),
    next('nextQuestionLosesItsServer', 'worker stops'),
  ];
}

export const QUESTION_ACTIONS: readonly CatalogAction<AskingWorld>[] = [
  opensApp,
  closesApp,
  askingAction('asks', 40, 'usual'),
  askingAction('modifiedClientAsks', 4, 'odd'),
  looksAround,
  asksAgain,
  changesWhatIsShown,
  comesBack,
  knocks,
  ...troublesOfQuestions<AskingWorld>(({ asking }) => asking.memory),
];
