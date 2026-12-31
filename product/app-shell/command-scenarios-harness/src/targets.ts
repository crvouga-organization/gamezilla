import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type {
  ScenarioProbe,
  SystemDefinition,
} from '@platform/deterministic-scenario-shared/system-definition';
import {
  type SystemTarget,
  systemTarget,
} from '@platform/deterministic-scenario-shared/system-target';
import type {
  FaultSpec,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { Gen } from '@platform/test-runtime-shared/gen';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { NO_TROUBLE } from '@product/command-contents-harness/connection';
import type { Row, Trace } from '@product/command-contents-harness/database';
import { REFUSALS, rowsOf } from '@product/command-contents-harness/database';
import { MEMBERS } from '@product/command-contents-harness/people';
import { isUnfinished } from '@product/command-contents-harness/people-concerned';
import { acceptsStep } from './accepted-steps';
import {
  COMMAND_STEPS,
  COURSE_ACTIONS,
  comeBack,
  FAULT_ACTIONS,
  PROOF_ACTIONS,
  RIGHTS_COMMANDS,
  savesOf,
  watchProofs,
} from './actions';
import { oneOf } from './arguments';
import { COMMANDS } from './commands';
import { COMMAND_INVARIANTS, RIGHTS_INVARIANTS } from './invariants';
import { unlikeListsReadInFull } from './kept-lists';
import type { Moment } from './moments';
import { sendAgain, workInBackground } from './moments';
import { dataThatChanged, sayFarewell } from './personal-data';
import type { Parts } from './stage';
import { nowOn, PRODUCTION_PARTS } from './stage';
import { START_MS, startingPoint } from './starting-point';
import type { Delivery, World } from './world';
import { canStopRetry, openWorld } from './world';

const COMMAND_FAULTS: Readonly<Record<string, FaultSpec>> = {
  arrivesAgain: {
    fault: 'message-reordering',
    boundary: 'app to server',
    level: 'ordinary',
    contract:
      'A request that the app gave up on can still arrive, after later requests of the same and of other devices.',
  },
  nextRequestArrivesTwice: {
    fault: 'message-duplication',
    boundary: 'app to server',
    level: 'ordinary',
    contract:
      'The app sends a request again while the first one is still being handled.',
  },
  nextAnswerIsLost: {
    fault: 'delayed-acknowledgement',
    boundary: 'server to database',
    level: 'ordinary',
    contract:
      'The connection to the database can break after a commit and before its answer.',
  },
  nextCommitIsRefused: {
    fault: 'transaction-failure',
    boundary: 'server to database',
    level: 'ordinary',
    contract:
      'The database can refuse a commit because of another transaction, which has to be repeated.',
  },
  nextStatementMeetsDeadlock: {
    fault: 'transaction-failure',
    boundary: 'server to database',
    level: 'harsh',
    contract:
      'The database can end a transaction at any statement to resolve a deadlock.',
  },
  nextWorkerStops: {
    fault: 'process-restart',
    boundary: 'server',
    level: 'harsh',
    contract:
      'The platform can stop a worker waiting for the database, including after a commit or on a retry. The app sends the request again.',
  },
  backgroundRoundStops: {
    fault: 'process-restart',
    boundary: 'server',
    level: 'harsh',
    contract:
      'The platform can stop a background round whenever it waits for the database, and a later round goes on.',
  },
};

type CommandArgs = { readonly leaver: string | null };

const NOBODY_LEAVES: CommandArgs = { leaver: null };

const RUNTIME = defineRuntime({
  default: true,
  name: 'virtual',
  create: () => virtualTimeRuntime({ startTime: START_MS }),
});

const FEATURES = [
  'product/profile/account-privacy-shared',
  'product/auth/auth-shared',
  'product/billing/billing-shared',
  'product/friends/friends-shared',
  'product/play/game-matchmaking-shared',
  'product/puzzles/puzzle-import-shared',
  'product/play/game-puzzle-shared',
  'product/play/game-session-app-module-shared',
  'product/notifications/notifications-shared',
  'product/observatory/observatory-shared',
  'product/permissions/permissions-shared',
  'product/profile/profile-shared',
  'product/spaces/spaces-shared',
] as const;

const SIMULATION =
  'The whole production server handles real requests: sign-in, permission check, commands, receipts, transactions, outbox and background rounds, on an in-memory PostgreSQL and with the production room in the same process. The payment provider answers from memory, no push message leaves the server, and the database runs one statement at a time.';

function rowsIn(
  { memory }: World,
  table: string,
  isIt: (row: Row) => boolean
): number {
  return [...(memory.contents.get(table)?.values() ?? [])].filter(isIt).length;
}

const isKept = (row: Row): boolean => row['deleted_at'] === null;

function observe(world: World): Observation {
  const { memory, moments, offline, gone } = world;
  const last = moments.at(-1);
  const [verdict] = last?.reactions[0]?.verdicts.values() ?? [];
  return {
    last: last?.kind ?? 'none',
    answer: verdict?.code ?? verdict?.status ?? 'none',
    trouble: memory.next.kind,
    struck: last?.struck ? last.trouble : 'none',
    offline: offline.size,
    waiting: [...offline.values()].flat().length,
    gone: gone.size,
    spaces: rowsIn(world, 'spaces', isKept),
    guests: rowsIn(world, 'spaces_users', isKept),
    friends: rowsIn(world, 'friends_requests', isKept),
    blocks: rowsIn(world, 'friends_blocks', isKept),
    notes: rowsIn(world, 'notifications', isKept),
    games: rowsIn(
      world,
      'chess_multiplayer_games',
      (row) => row['outcome'] === 'ongoing'
    ),
    searches: rowsIn(
      world,
      'chess_opponent_searches',
      (row) => row['standing'] === 'open'
    ),
    puzzles: rowsIn(world, 'puzzle_content_revisions', isKept),
    attempts: rowsIn(world, 'puzzle_content_attempts', isKept),
    undelivered: rowsIn(
      world,
      'outbox_deliveries',
      (row) => row['processed_at'] === null
    ),
    operations: rowsIn(world, 'sync_engine_operations', isUnfinished),
  };
}

const SECOND_MS = 1_000;
const MINUTE_MS = 60_000;
const LEASES_END_AFTER_MS = 6 * MINUTE_MS;
const RESTS_MS = [SECOND_MS, LEASES_END_AFTER_MS, MINUTE_MS] as const;

const isBefore = (time: unknown, now: number): boolean =>
  typeof time === 'string' && Date.parse(time) < now;

function unfinishedWork({ memory, stage }: World): readonly Trace[] {
  const now = nowOn(stage);
  const rowsOf = (table: string): readonly Row[] => [
    ...(memory.contents.get(table)?.values() ?? []),
  ];
  const deliveries = rowsOf('outbox_deliveries').filter(
    (row) => row['processed_at'] === null && isBefore(row['available_at'], now)
  );
  const operations = rowsOf('sync_engine_operations').filter(
    ({ status, expires_at: end }) =>
      status === 'accepted' ||
      status === 'running' ||
      (status === 'retrying' && isBefore(end, now))
  );
  return [
    ...deliveries.map((row) => ({
      place: String(row['consumer_id']),
      text: `delivery to ${String(row['consumer_id'])}, tried ${String(row['attempts'])} times: ${String(row['last_error'])}`,
    })),
    ...operations.map((row) => ({
      place: String(row['name']),
      text: `${String(row['name'])} is ${String(row['status'])}: ${String(row['reason'])}`,
    })),
  ];
}

function queuesOf(moments: readonly Moment[]): readonly Delivery[] {
  const sent = new Set(
    moments.flatMap(({ kind, reactions }) =>
      kind === 'saves' ? reactions.map(({ delivery }) => delivery) : []
    )
  );
  const queues = new Map<string, Delivery>();
  for (const delivery of sent) {
    const { device, envelopes, isModified } = delivery;
    const key = isModified ? `request ${String(queues.size)}` : device.name;
    const earlier = queues.get(key)?.envelopes ?? [];
    queues.set(key, { ...delivery, envelopes: [...earlier, ...envelopes] });
  }
  return [...queues.values()];
}

async function comeToRest({
  run,
  surface: world,
}: ScenarioProbe<World>): Promise<void> {
  const { memory, moments, offline, leaver, gone } = world;
  memory.next = NO_TROUBLE;
  for (const name of [...offline.keys()]) await comeBack(world, name);
  for (const restMs of RESTS_MS) {
    await run.advanceTime(restMs);
    await workInBackground(world, NO_TROUBLE);
  }
  const queues = queuesOf(moments);
  if (queues.length > 0) await sendAgain(world, queues);
  const unfinished = unfinishedWork(world);
  const altered = await dataThatChanged(world);
  const refusals = rowsOf(world.stage.place.database, REFUSALS);
  const [person = leaver] = gone;
  const lists = await unlikeListsReadInFull(world);
  const farewell = person === null ? null : await sayFarewell(world, person);
  memory.ending = {
    refusals,
    unfinished,
    altered,
    farewell,
    lists:
      farewell === null || lists.length > 0
        ? lists
        : await unlikeListsReadInFull(world),
  };
}

const LEAVING_SHARE = 0.25;

const anybodyMayLeave: Gen<CommandArgs> = (rng) => ({
  leaver: rng.next() < LEAVING_SHARE ? oneOf(rng, MEMBERS) : null,
});

export type Scope = {
  readonly parts?: Parts;
  readonly actions?: readonly string[];
  readonly invariants?: readonly string[];
  readonly leaver?: string | null;
  readonly maxSteps?: number;
};

const isWithin = (names: readonly string[] | undefined, name: string) =>
  names === undefined || names.includes(name);

function within(
  { actions, invariants, maxSteps }: Scope,
  definition: SystemDefinition<World>
): SystemTarget<World> {
  const { overlapping = [], faults = {} } = definition;
  return systemTarget<World>({
    ...definition,
    ...(actions === undefined ? {} : { actions }),
    overlapping: overlapping.filter((name) => isWithin(actions, name)),
    faults: Object.fromEntries(
      Object.entries(faults).filter(([name]) => isWithin(actions, name))
    ),
    invariants: definition.invariants.filter(({ id }) =>
      isWithin(invariants, id)
    ),
    maxSteps: maxSteps ?? definition.maxSteps,
  });
}

function canArmWorkerStop(
  { memory }: World,
  { action, args }: ScenarioStep
): boolean {
  if (action !== COMMAND_STEPS.nextWorkerStops.name) return true;
  return args[0] === 'retry'
    ? canStopRetry(memory.next)
    : memory.next.kind === 'none';
}

function watchCommandFaults(world: World) {
  const armed = world.memory.next.kind !== 'none';
  const finish = world.faults.watch(...Object.keys(COMMAND_FAULTS));
  return () => {
    for (const index of savesOf(world).keys())
      world.faults.visit('arrivesAgain', [index], false, 'after');
    const sites = finish();
    if (!armed) return sites;
    return Object.fromEntries(
      Object.entries(sites).map(([name, choices]) => [
        name,
        choices.filter(
          ({ fired, phase, placement }) =>
            fired || phase === 'retry' || placement !== 'before'
        ),
      ])
    );
  };
}

export function everybodyTarget(scope: Scope = {}): SystemTarget<World> {
  const { parts = PRODUCTION_PARTS, leaver } = scope;
  return within(scope, {
    id: 'commands/everybody',
    title: 'Every command, sent by everybody in any order',
    domain: 'persistence',
    sources: [
      ...FEATURES,
      'product/app-shell/app-root-server',
      'product/moderation/moderation-shared',
      'product/app-shell/app-shell-server',
      'product/app-shell/app-shell-shared',
      'product/spaces/spaces-server',
      'platform/outbox/outbox-shared',
      'platform/sync-engine/sync-engine-server',
      'platform/sync-engine/sync-engine-shared',
    ],
    mechanisms: [
      'property-based',
      'model-based',
      'metamorphic',
      'fault-injection',
      'concurrency',
    ],
    simulation: SIMULATION,
    system: defineSystem<World, CommandArgs>({
      name: 'commands.everybody',
      args: NOBODY_LEAVES,
      sample: () =>
        leaver === undefined ? anybodyMayLeave : () => ({ leaver }),
      runtimes: [RUNTIME],
      create: async (session, chosen) =>
        openWorld(
          session,
          { point: await startingPoint(), parts },
          chosen.leaver
        ),
      actions: [...COMMAND_STEPS.commands, ...COURSE_ACTIONS, ...FAULT_ACTIONS],
    }),
    overlapping: [...COMMANDS.keys()],
    faults: COMMAND_FAULTS,
    watchFaults: watchCommandFaults,
    invariants: COMMAND_INVARIANTS,
    enabled: canArmWorkerStop,
    accepts: acceptsStep,
    observe,
    settle: comeToRest,
    elapse: { minMs: SECOND_MS, maxMs: 120 * MINUTE_MS },
    maxSteps: 20,
  });
}

export function rightsTarget(scope: Scope = {}): SystemTarget<World> {
  const { parts = PRODUCTION_PARTS } = scope;
  return within(scope, {
    id: 'commands/rights',
    title: 'Who may send which command',
    domain: 'auth',
    sources: FEATURES,
    mechanisms: ['property-based', 'model-based', 'fault-injection'],
    simulation: SIMULATION,
    system: defineSystem<World, CommandArgs>({
      name: 'commands.rights',
      args: NOBODY_LEAVES,
      runtimes: [RUNTIME],
      create: async (session, { leaver }) =>
        openWorld(session, { point: await startingPoint(), parts }, leaver),
      actions: [...RIGHTS_COMMANDS, ...PROOF_ACTIONS],
    }),
    faults: {
      asksWithASignInFromTheFuture: {
        fault: 'clock-skew',
        boundary: 'sign-in to server',
        level: 'extreme',
        contract:
          'The clock that dates a sign-in can run ahead of the clock that checks it.',
      },
    },
    watchFaults: watchProofs,
    invariants: RIGHTS_INVARIANTS,
    settle: ({ surface }) => workInBackground(surface, NO_TROUBLE),
    accepts: acceptsStep,
    observe,
    maxSteps: 16,
  });
}

export const RIGHTS_TARGET = rightsTarget();
export const EVERYBODY_TARGET = everybodyTarget();
export const COMMAND_TARGETS: readonly ScenarioTarget[] = [
  RIGHTS_TARGET,
  EVERYBODY_TARGET,
];
