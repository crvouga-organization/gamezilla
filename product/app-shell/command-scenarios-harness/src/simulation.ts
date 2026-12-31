import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { SystemDefinition } from '@platform/deterministic-scenario-shared/system-definition';
import {
  type SystemTarget,
  systemTarget,
} from '@platform/deterministic-scenario-shared/system-target';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import type { Row } from '@product/command-contents-harness/database';
import { isUnfinished } from '@product/command-contents-harness/people-concerned';
import type { Parts } from '@product/product-server-harness/stage';
import { START_MS } from '@product/product-server-harness/starting-point';
import type { World } from './world';

export const SAVE_FAULTS = {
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
  nextStatementTakesTooLong: {
    fault: 'timeout',
    boundary: 'server to database',
    level: 'ordinary',
    contract:
      'The database can give up on any statement that takes too long while a command is handled. The app sends the request again.',
  },
  nextWorkerStops: {
    fault: 'process-restart',
    boundary: 'server',
    level: 'harsh',
    contract:
      'The platform can stop a worker waiting for the database, including after a commit or on a retry. The app sends the request again.',
  },
} as const satisfies Readonly<Record<string, FaultSpec>>;

export type CommandArgs = { readonly leaver: string | null };

export const NOBODY_LEAVES: CommandArgs = { leaver: null };

export const RUNTIME = defineRuntime({
  default: true,
  name: 'virtual',
  create: () => virtualTimeRuntime({ startTime: START_MS }),
});

export const FEATURES = [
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

export const SIMULATION =
  'The whole production server handles real requests: sign-in, permission check, commands, receipts, transactions, outbox and background rounds, on an in-memory PostgreSQL and with the production room in the same process. The payment provider answers from memory, no push message leaves the server, and the database runs one statement at a time.';

function rowsIn(
  { memory }: World,
  table: string,
  isIt: (row: Row) => boolean
): number {
  return [...(memory.contents.get(table)?.values() ?? [])].filter(isIt).length;
}

const isKept = (row: Row): boolean => row['deleted_at'] === null;

export function observe(world: World): Observation {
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

export const SECOND_MS = 1_000;
export const MINUTE_MS = 60_000;

export type Scope = {
  readonly parts?: Parts;
  readonly actions?: readonly string[];
  readonly invariants?: readonly string[];
  readonly leaver?: string | null;
  readonly maxSteps?: number;
};

const isWithin = (names: readonly string[] | undefined, name: string) =>
  names === undefined || names.includes(name);

export function within<S extends World>(
  { actions, invariants, maxSteps }: Scope,
  definition: SystemDefinition<S>
): SystemTarget<S> {
  const { overlapping = [], faults = {} } = definition;
  return systemTarget<S>({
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
