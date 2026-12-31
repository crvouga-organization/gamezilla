import { present } from '@platform/assert-shared/present';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioSetup } from '@platform/deterministic-scenario-shared/scenario';
import type {
  SystemDefinition,
  SystemInvariant,
} from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type {
  ExecutionLimits,
  FidelityGaps,
  GapsByFidelity,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { FEEDBACK_TARGET } from '@product/feedback-harness/feedback-target';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { ACCOUNT_COMMANDS } from './account-commands';
import { isDevice, isPerson } from './cast';
import type { JourneyCommand } from './commands';
import { untriedFirst } from './commands';
import { DEVICE_COMMANDS } from './device-commands';
import { DEPENDS_ON_THE_MACHINE } from './errands';
import { FRIEND_COMMANDS, PLAY_COMMANDS } from './friend-commands';
import { GAME_COMMANDS } from './game-commands';
import { JOURNEY_INVARIANTS } from './journey-invariants';
import type { StartState } from './journey-system';
import {
  JOURNEY_SYSTEM,
  prepareJourney,
  START_STATES,
  startingAs,
} from './journey-system';
import type { JourneyWorld } from './journey-world';
import { worldOf } from './journey-world';
import type { Look } from './outages';
import {
  APP_FAULTS,
  OUTAGE_COMMANDS,
  recoverAndLook,
  watchOutages,
} from './outages';
import { movesIn, stageOf } from './playable-games';
import { SPACE_COMMANDS } from './space-commands';
import { lookAround } from './survey';
import { withoutCryptoThreads } from './threadless-crypto';

export const PERSONAL_COMMANDS: readonly JourneyCommand[] = [
  ...ACCOUNT_COMMANDS,
  ...FRIEND_COMMANDS,
  ...PLAY_COMMANDS,
  ...SPACE_COMMANDS,
  ...GAME_COMMANDS,
  ...DEVICE_COMMANDS,
];

const LARGEST_INDEX = 50;
const MOST_STEPS = 32;
const LONGEST_JOURNEY_MS = 240_000;

const REHEARSAL: ScenarioSetup = {
  fidelity: 'in-process',
  seed: 1,
  input: { state: 4, game: 0 },
  network: null,
  decisions: null,
};

function isKnownArgument(value: JsonValue): boolean {
  return (
    isDevice(value) ||
    (typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 0 &&
      value <= LARGEST_INDEX)
  );
}

function observeModel({
  model,
  outages,
  slowPhones,
  hands,
}: JourneyWorld): Observation {
  const devices = Object.values(model.devices);
  const games = model.spaces.flatMap(({ table }) =>
    table.game === null ? [] : table.game.progress.possible().map(stageOf)
  );
  return {
    withAccount: devices.filter(({ holder }) => isPerson(holder.known()))
      .length,
    closed: devices.filter(({ app }) => app === 'closed').length,
    visiting: devices.filter(({ at }) => at !== null).length,
    outages: [...outages.values()].map(({ kind }) => kind),
    slowPhones: slowPhones.size,
    undecided: hands.undecided.length,
    ties: model.ties.map(({ tie }) => tie.known() ?? 'unsure'),
    spaces: model.spaces.map(({ status }) => status.known() ?? 'unsure'),
    games,
    moves: model.spaces.map(({ table }) =>
      Math.max(0, ...(table.game?.progress.possible() ?? []).map(movesIn))
    ),
    puzzles: model.spaces.some(({ table }) => table.puzzles !== null),
  };
}

const rehearsal: { over: Promise<void> | null } = { over: null };

async function rehearse(target: ScenarioTarget): Promise<void> {
  await prefetchDeferred();
  await target.play(REHEARSAL, () => Promise.resolve(), null);
}

function longEnough(limits: ExecutionLimits | null): ExecutionLimits | null {
  return limits === null
    ? null
    : { ...limits, stallMs: Math.max(limits.stallMs, LONGEST_JOURNEY_MS) };
}

function rehearsedOnce(target: ScenarioTarget): ScenarioTarget {
  return {
    ...target,
    play: (setup, drive, limits) =>
      setup.fidelity === 'in-process'
        ? withoutCryptoThreads(async () => {
            rehearsal.over ??= rehearse(target);
            await rehearsal.over;
            return target.play(setup, drive, longEnough(limits));
          })
        : target.play(setup, drive, longEnough(limits)),
  };
}

type Command = CatalogAction<ProductHarness>;

export type JourneyPart = {
  readonly id: string;
  readonly title: string;
  readonly commands: readonly JourneyCommand[];
  readonly outages: readonly JourneyCommand[];
  readonly starts: readonly StartState[];
  readonly invariants: readonly SystemInvariant<ProductHarness>[];
  readonly differs?: Partial<SystemDefinition<ProductHarness>>;
};

const WHOLE_APP: JourneyPart = {
  id: 'journeys/app',
  title: 'Several people use the whole app at once, through its screens',
  commands: PERSONAL_COMMANDS,
  outages: OUTAGE_COMMANDS,
  starts: START_STATES,
  invariants: JOURNEY_INVARIANTS,
};

function named(
  commands: readonly JourneyCommand[],
  names: readonly string[]
): readonly JourneyCommand[] {
  return names.map((name) =>
    present(
      commands.find((command) => command.name === name),
      `the command ${name}`
    )
  );
}

function claimsAbout(
  subjects: readonly string[]
): readonly SystemInvariant<ProductHarness>[] {
  return JOURNEY_INVARIANTS.filter(({ id }) =>
    subjects.some((subject) => id.startsWith(`${subject}.`))
  );
}

const PEOPLE_PART: JourneyPart = {
  id: 'journeys/people',
  title: 'Several people sign in and out, and become and stop being friends',
  commands: [
    ...ACCOUNT_COMMANDS,
    ...FRIEND_COMMANDS,
    ...named(DEVICE_COMMANDS, [
      'closeApp',
      'openApp',
      'lookAtInbox',
      'searchFor',
    ]),
  ],
  outages: named(OUTAGE_COMMANDS, [
    'requestsFail',
    'requestsWait',
    'answersGetLost',
    'connectionRecovers',
    'putAppAway',
    'phoneFallsAsleep',
    'personReturns',
    'phoneGetsSlow',
  ]),
  starts: ['guests', 'asked', 'friends'],
  invariants: claimsAbout(['app', 'accounts', 'friends']),
};

const SPACES_PART: JourneyPart = {
  id: 'journeys/spaces',
  title: 'Several people meet in spaces and play games and puzzles there',
  commands: [
    ...named(ACCOUNT_COMMANDS, ['signIn']),
    ...SPACE_COMMANDS,
    ...GAME_COMMANDS,
    ...named(DEVICE_COMMANDS, [
      'reloadApp',
      'openPuzzles',
      'moveOnToNextPuzzle',
    ]),
  ],
  outages: named(OUTAGE_COMMANDS, [
    'loseConnection',
    'loseRoomConnection',
    'connectionRecovers',
    'putAppAway',
    'phoneFallsAsleep',
    'personReturns',
    'loseServer',
    'phoneGetsSlow',
  ]),
  starts: ['together', 'playing'],
  invariants: claimsAbout(['app', 'accounts', 'spaces', 'games']),
  differs: {
    sources: [
      'product/app-shell/app-shell-harness',
      'product/app-shell/app-root-client',
      'product/play/game-session-server',
      'product/spaces/spaces-client',
    ],
  },
};

const NOTHING_IS_ABORTED =
  'The database runs one transaction after the other and answers each statement at once. With several connections Postgres aborts one of two transactions that conflict, and refuses its statements that were already on their way.';

export const WHEN_SIMULATED: FidelityGaps = {
  actions: {},
  observations: {},
  noise: {},
  network: null,
  time: NOTHING_IS_ABORTED,
};

type Reasons = Readonly<Record<string, string>>;

const NEEDS_THE_SIMULATED_NETWORK =
  'only the simulated network can hold, fail or half-answer the requests of one device';

const TAKES_THE_TIME_IT_TAKES =
  'the database worker of a real browser takes the time it takes, and nobody can slow it down from outside';

const ALWAYS_SHOWS_THE_PAGE =
  'the real browser of the stack always shows its page, and nobody can put it away from outside';

const CANNOT_BE_DONE: Reasons = {
  putAppAway: ALWAYS_SHOWS_THE_PAGE,
  phoneFallsAsleep: ALWAYS_SHOWS_THE_PAGE,
  personReturns: ALWAYS_SHOWS_THE_PAGE,
  loseRoomConnection:
    'a real browser cannot drop its room socket and keep its other requests',
  requestsFail: NEEDS_THE_SIMULATED_NETWORK,
  requestsWait: NEEDS_THE_SIMULATED_NETWORK,
  answersGetLost: NEEDS_THE_SIMULATED_NETWORK,
  loseServer: 'the servers of the real stack are processes of its launcher',
  phoneGetsSlow: TAKES_THE_TIME_IT_TAKES,
  phoneGetsVerySlow: TAKES_THE_TIME_IT_TAKES,
};

function about(reasons: Reasons, names: readonly string[]): Reasons {
  return Object.fromEntries(
    Object.entries(reasons).filter(([name]) => names.includes(name))
  );
}

const NOTHING_IS_SIMULATED =
  'Waits, elapsed time and outages take as long as they say, because no clock is simulated. The Postgres of the stack is an emulation that finishes one statement before it starts the next, so a slow one holds up everybody.';

function gapsAmong(commands: readonly string[]): GapsByFidelity {
  return {
    'in-process': WHEN_SIMULATED,
    localhost: {
      actions: about(CANNOT_BE_DONE, commands),
      observations: {},
      noise: DEPENDS_ON_THE_MACHINE,
      network: null,
      time: NOTHING_IS_SIMULATED,
    },
  };
}

export type Alterations = {
  readonly id?: string;
  readonly alter?: (command: Command) => Command;
  readonly look?: Look;
};

export function targetFor(
  part: JourneyPart,
  { id = part.id, alter = (command) => command, look = lookAround }: Alterations
): ScenarioTarget {
  const commands = [...part.commands, ...part.outages];
  const faults = Object.fromEntries(
    Object.entries(APP_FAULTS).filter(([name]) =>
      part.outages.some((outage) => outage.name === name)
    )
  );
  return rehearsedOnce(
    systemTarget<ProductHarness>({
      id,
      title: part.title,
      domain: 'multiplayer',
      sources: [
        'product/app-shell/app-shell-harness',
        'product/app-shell/app-root-client',
      ],
      mechanisms: [
        'model-based',
        'invariant',
        'fault-injection',
        'concurrency',
      ],
      simulation:
        'One window shows one person at a time, so their gestures take turns. HTTP and rooms are in memory, and time is virtual.',
      system: JOURNEY_SYSTEM,
      runtimes: { 'in-process': 'in-process', localhost: 'bun-webview' },
      gaps: gapsAmong(commands.map(({ name }) => name)),
      actions: untriedFirst(commands).map(alter),
      overlapping: part.commands.map(({ name }) => name),
      faults,
      watchFaults: watchOutages(Object.keys(faults)),
      invariants: part.invariants,
      inputs: startingAs(part.starts),
      prepare: prepareJourney,
      settle: (probe) => recoverAndLook(probe, look),
      observe: (s) => observeModel(worldOf(s)),
      accepts: ({ args }) => args.every(isKnownArgument),
      elapse: { minMs: 1_000, maxMs: 90_000 },
      maxSteps: MOST_STEPS,
      ...part.differs,
    })
  );
}

export function appTarget(alterations: Alterations = {}): ScenarioTarget {
  return targetFor(WHOLE_APP, alterations);
}

export const PEOPLE_TARGET = targetFor(PEOPLE_PART, {});
export const SPACES_TARGET = targetFor(SPACES_PART, {});

export function journeyTargets(look: Look): readonly ScenarioTarget[] {
  return [
    FEEDBACK_TARGET,
    ...[WHOLE_APP, PEOPLE_PART, SPACES_PART].map((part) =>
      targetFor(part, { look })
    ),
  ];
}

export const JOURNEY_TARGETS: readonly ScenarioTarget[] = [
  FEEDBACK_TARGET,
  appTarget(),
  PEOPLE_TARGET,
  SPACES_TARGET,
];
