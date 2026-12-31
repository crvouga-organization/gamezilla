import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioProbe } from '@platform/deterministic-scenario-shared/system-definition';
import type { SystemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { Gen } from '@platform/test-runtime-shared/gen';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { NO_TROUBLE } from '@product/command-contents-harness/connection';
import { DEVICE_NAMES, NOBODY } from '@product/command-contents-harness/people';
import {
  acceptsStep,
  isDevice,
  isPlace,
} from '@product/command-scenarios-harness/accepted-steps';
import {
  COMMAND_STEPS,
  comeBack,
} from '@product/command-scenarios-harness/actions';
import { workInBackground } from '@product/command-scenarios-harness/moments';
import type {
  CommandArgs,
  Scope,
} from '@product/command-scenarios-harness/simulation';
import {
  FEATURES,
  MINUTE_MS,
  NOBODY_LEAVES,
  observe,
  RUNTIME,
  SECOND_MS,
  within,
} from '@product/command-scenarios-harness/simulation';
import type { World } from '@product/command-scenarios-harness/world';
import {
  deviceNamed,
  openWorld,
} from '@product/command-scenarios-harness/world';
import { DOORS } from '@product/product-server-harness/doors';
import {
  exampleFrom,
  isWellFormed,
} from '@product/product-server-harness/recipes';
import {
  anotherServer,
  PRODUCTION_PARTS,
} from '@product/product-server-harness/stage';
import {
  startingPoint,
  WHILE_SIGNED_IN,
} from '@product/product-server-harness/starting-point';
import { isAim } from './aimed-plans';
import { QUESTION_ACTIONS } from './question-actions';
import { QUESTION_RULES } from './question-rules';
import { QUESTIONS, questionNamed } from './questions';
import type { AskingWorld } from './readers';
import { everybodyLooksOnceMore, openReader } from './readers';

export const QUESTION_FAULTS: Readonly<Record<string, FaultSpec>> = {
  nextQuestionTakesTooLong: {
    fault: 'timeout',
    boundary: 'server to database',
    level: 'ordinary',
    contract:
      'The database can give up on any statement that takes too long while a question is answered.',
  },
  nextQuestionLosesItsServer: {
    fault: 'process-restart',
    boundary: 'server',
    level: 'harsh',
    contract:
      'The platform can stop a worker while it answers a question, and the app asks again.',
  },
};

type AskingArgs = CommandArgs & { readonly open: readonly string[] };

const NOTHING_IS_OPEN: AskingArgs = { ...NOBODY_LEAVES, open: [] };

const someAppsAreOpen: Gen<AskingArgs> = (rng) => {
  const share = rng.next();
  return {
    ...NOBODY_LEAVES,
    open: DEVICE_NAMES.filter((name) => name !== NOBODY && rng.next() < share),
  };
};

async function openAskingWorld(
  world: World,
  open: readonly string[]
): Promise<AskingWorld> {
  const asking: AskingWorld = {
    ...world,
    asking: {
      readers: new Map(),
      sightings: [],
      surprises: [],
      untold: [],
      otherServer: await anotherServer(world, world.stage),
      memory: { next: NO_TROUBLE },
    },
  };
  for (const name of open) await openReader(asking, deviceNamed(world, name));
  return asking;
}

type Wished = readonly (JsonValue | undefined)[];

const isAnyWish = ([name, recipe = null]: Wished): boolean =>
  typeof name === 'string' && QUESTIONS.has(name) && isWellFormed(recipe);

const isUsualWish = (wish: Wished): boolean => {
  const [name, recipe = null] = wish;
  return (
    isAnyWish(wish) && questionNamed(String(name)).isValid(exampleFrom(recipe))
  );
};

const areWishes = (
  wishes: JsonValue | undefined,
  isOne: (wish: Wished) => boolean
): boolean =>
  Array.isArray(wishes) &&
  wishes.every((wish) => Array.isArray(wish) && isOne(wish));

const isAtADoor = ([name, recipe = null]: Wished): boolean =>
  typeof name === 'string' &&
  isWellFormed(recipe) &&
  DOORS.get(name)?.schema.safeParse(exampleFrom(recipe)).success === true;

const ACCEPTS: ReadonlyMap<string, (step: ScenarioStep) => boolean> = new Map([
  [
    'asks',
    ({ args: [device, ...wish] }) => isDevice(device) && isUsualWish(wish),
  ],
  [
    'modifiedClientAsks',
    ({ args: [device, ...wish] }) => isDevice(device) && isAnyWish(wish),
  ],
  [
    'looksAround',
    ({ args: [device, wishes] }) =>
      isDevice(device) && areWishes(wishes, isUsualWish),
  ],
  [
    'knocks',
    ({ args: [device, wishes] }) =>
      isDevice(device) && areWishes(wishes, isAtADoor),
  ],
  ['changesWhatIsShown', isAim],
  ['opensApp', ({ args }) => isDevice(args[0])],
  ['closesApp', ({ args }) => isDevice(args[0])],
  [
    'asksAgain',
    ({ args: [device, fromTheEnd] }) =>
      isDevice(device) &&
      Number.isSafeInteger(fromTheEnd) &&
      Number(fromTheEnd) >= 0,
  ],
  ['nextQuestionTakesTooLong', ({ args }) => isPlace(args)],
  ['nextQuestionLosesItsServer', ({ args }) => isPlace(args)],
]);

const acceptsQuestionStep = (step: ScenarioStep): boolean =>
  (ACCEPTS.get(step.action) ?? acceptsStep)(step);

function observeQuestions(world: AskingWorld): Observation {
  const { readers, sightings, memory } = world.asking;
  const last = sightings.at(-1);
  return {
    ...observe(world),
    readers: readers.size,
    open: [...readers.values()].reduce((sum, { open }) => sum + open.size, 0),
    question: last?.asked.question ?? 'none',
    said:
      last === undefined ? 'nothing' : `${last.occasion}: ${last.reply.status}`,
    trouble: memory.next.kind,
  };
}

const RESTS_MS = [SECOND_MS, MINUTE_MS] as const;

async function comeToRest({
  run,
  surface: world,
}: ScenarioProbe<AskingWorld>): Promise<void> {
  const { memory, offline, asking } = world;
  memory.next = NO_TROUBLE;
  asking.memory.next = NO_TROUBLE;
  for (const name of [...offline.keys()]) await comeBack(world, name);
  for (const restMs of RESTS_MS) {
    await run.advanceTime(restMs);
    await workInBackground(world, NO_TROUBLE);
  }
  await everybodyLooksOnceMore(world);
}

function watchQuestionFaults(world: AskingWorld) {
  return world.faults.watch(...Object.keys(QUESTION_FAULTS));
}

const SOURCES = [
  ...FEATURES,
  'product/app-shell/app-root-server',
  'product/app-shell/app-shell-server',
  'product/app-shell/app-shell-shared',
  'product/app-shell/app-module-shared',
  'product/friends/friends-server',
  'product/play/game-session-server',
  'product/search/user-search-shared',
  'product/spaces/spaces-server',
  'platform/sync-engine/sync-engine-server',
  'platform/sync-engine/sync-engine-shared',
] as const;

export function questionsTarget(scope: Scope = {}): SystemTarget<AskingWorld> {
  const { parts = PRODUCTION_PARTS } = scope;
  return within(scope, {
    id: 'questions/everybody',
    title: 'Every question, asked by everybody while others change things',
    domain: 'persistence',
    sources: SOURCES,
    mechanisms: [
      'property-based',
      'model-based',
      'metamorphic',
      'fault-injection',
    ],
    simulation:
      'Two whole production servers answer the questions of real apps from the same in-memory PostgreSQL that every command of every person changes. Each app remembers its answers and their proofs and asks again when a message tells it to. A freshly started server on a copy of the database says what is right.',
    system: defineSystem<AskingWorld, AskingArgs>({
      name: 'questions.everybody',
      args: NOTHING_IS_OPEN,
      sample: () => someAppsAreOpen,
      runtimes: [RUNTIME],
      create: async (session, { leaver, open }) =>
        openAskingWorld(
          await openWorld(
            session,
            { point: await startingPoint(), parts },
            leaver
          ),
          open
        ),
      actions: [
        ...COMMAND_STEPS.commands,
        COMMAND_STEPS.backgroundRound,
        COMMAND_STEPS.goesOffline,
        COMMAND_STEPS.signsInAgain,
        ...Object.values(COMMAND_STEPS.rooms),
        ...QUESTION_ACTIONS,
      ],
    }),
    faults: QUESTION_FAULTS,
    watchFaults: watchQuestionFaults,
    invariants: QUESTION_RULES,
    accepts: acceptsQuestionStep,
    observe: observeQuestions,
    settle: comeToRest,
    elapse: { minMs: SECOND_MS, maxMs: 120 * MINUTE_MS },
    starts: WHILE_SIGNED_IN,
    maxSteps: 20,
  });
}
