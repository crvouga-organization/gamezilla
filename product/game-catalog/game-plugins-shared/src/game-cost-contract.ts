import { isTurnRules } from '@platform/turn-game-shared/game-capabilities';
import {
  type AnyGameRegistration,
  isGameRegistration,
} from '@product/game-session-shared/game-definition';

export type GameCostBudget = {
  readonly localMoveMaxWorkerInvocations: number;
  readonly localMoveMaxPlanetScaleQueries: number;
  readonly localMoveMaxNetworkMessages: number;
  readonly liveMultiplayerMoveMaxPlanetScaleQueries: number;
};

export type GameCostException = {
  readonly gameId: string;
  readonly reason: string;
  readonly owner: string;
  readonly budget: GameCostBudget;
  readonly reviewBy: string;
};

type GameCostClassification = 'zero-cost-default' | 'hidden-state-exception';

export type GameCostProfile = {
  readonly gameId: string;
  readonly classification: GameCostClassification;
  readonly budget: GameCostBudget;
  readonly exception: GameCostException | null;
};

export const GAME_COST_PROFILE: GameCostBudget = {
  localMoveMaxWorkerInvocations: 0,
  localMoveMaxPlanetScaleQueries: 0,
  localMoveMaxNetworkMessages: 0,
  liveMultiplayerMoveMaxPlanetScaleQueries: 0,
} as const;

const HIDDEN_STATE_EXCEPTION_BUDGET: GameCostBudget = {
  ...GAME_COST_PROFILE,
  liveMultiplayerMoveMaxPlanetScaleQueries: 2,
} as const;

const HIDDEN_STATE_OWNER = 'game-platform';
const HIDDEN_STATE_REVIEW_BY = '2026-09-30';
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_HIDDEN_STATE_LIVE_QUERIES = 2;

export const HIDDEN_INFORMATION_COST_EXCEPTIONS: readonly GameCostException[] =
  [
    {
      gameId: 'battleship',
      reason:
        'Private fleet setup persistence until hidden-state Durable Object sealing is migrated.',
      owner: HIDDEN_STATE_OWNER,
      budget: HIDDEN_STATE_EXCEPTION_BUDGET,
      reviewBy: HIDDEN_STATE_REVIEW_BY,
    },
    {
      gameId: 'hearts',
      reason:
        'Private dealt hand persistence until hidden-state Durable Object sealing is migrated.',
      owner: HIDDEN_STATE_OWNER,
      budget: HIDDEN_STATE_EXCEPTION_BUDGET,
      reviewBy: HIDDEN_STATE_REVIEW_BY,
    },
    {
      gameId: 'word-tiles',
      reason:
        'Private tile rack and bag persistence until hidden-state Durable Object sealing is migrated.',
      owner: HIDDEN_STATE_OWNER,
      budget: HIDDEN_STATE_EXCEPTION_BUDGET,
      reviewBy: HIDDEN_STATE_REVIEW_BY,
    },
    {
      gameId: 'word-tiles-3',
      reason:
        'Private tile rack and bag persistence until hidden-state Durable Object sealing is migrated.',
      owner: HIDDEN_STATE_OWNER,
      budget: HIDDEN_STATE_EXCEPTION_BUDGET,
      reviewBy: HIDDEN_STATE_REVIEW_BY,
    },
    {
      gameId: 'word-tiles-4',
      reason:
        'Private tile rack and bag persistence until hidden-state Durable Object sealing is migrated.',
      owner: HIDDEN_STATE_OWNER,
      budget: HIDDEN_STATE_EXCEPTION_BUDGET,
      reviewBy: HIDDEN_STATE_REVIEW_BY,
    },
  ] as const;

export const FORBIDDEN_GAME_PLUGIN_IMPORTS = [
  '@product/infra-database-server',
  '@platform/sql-client-postgres-server',
  '@platform/http-client-shared',
  '@platform/http-client-server',
  '@platform/http-context-client',
  'wrangler',
  '@cloudflare/workers-types',
  'cloudflare:workers',
  'undici',
  'axios',
  'node-fetch',
  'got',
  'ky',
  'ws',
  'socket.io-client',
  'http',
  'https',
  'http2',
  'net',
  'tls',
  'node:http',
  'node:https',
  'node:http2',
  'node:net',
  'node:tls',
] as const;

const EXCEPTIONS_BY_GAME_ID: ReadonlyMap<string, GameCostException> = new Map(
  HIDDEN_INFORMATION_COST_EXCEPTIONS.map((entry) => [entry.gameId, entry])
);

function indexExceptions(
  exceptions: readonly GameCostException[]
): ReadonlyMap<string, GameCostException> {
  if (exceptions === HIDDEN_INFORMATION_COST_EXCEPTIONS)
    return EXCEPTIONS_BY_GAME_ID;
  return new Map(exceptions.map((entry) => [entry.gameId, entry]));
}

export function hasHiddenGameState(plugin: AnyGameRegistration): boolean {
  if (!isGameRegistration(plugin)) return false;
  const rules = plugin.registration.rules;
  return (
    rules.setup !== undefined ||
    (isTurnRules(rules) && rules.hands !== undefined)
  );
}

function assertExceptionMetadata(exception: GameCostException): void {
  if (exception.reason.trim().length < 16)
    throw new Error(
      `game cost contract: exception for "${exception.gameId}" must state a concrete reason`
    );
  if (exception.owner.trim().length === 0)
    throw new Error(
      `game cost contract: exception for "${exception.gameId}" must name an owner`
    );
  if (!ISO_DATE_RE.test(exception.reviewBy))
    throw new Error(
      `game cost contract: exception for "${exception.gameId}" must set reviewBy as YYYY-MM-DD`
    );
}

function assertExceptionBudget(exception: GameCostException): void {
  const { budget, gameId } = exception;
  if (
    budget.localMoveMaxWorkerInvocations !== 0 ||
    budget.localMoveMaxPlanetScaleQueries !== 0 ||
    budget.localMoveMaxNetworkMessages !== 0
  )
    throw new Error(
      `game cost contract: "${gameId}" exception must keep zero local-move cost`
    );
  const liveQueries = budget.liveMultiplayerMoveMaxPlanetScaleQueries;
  if (
    !Number.isSafeInteger(liveQueries) ||
    liveQueries <= 0 ||
    liveQueries > MAX_HIDDEN_STATE_LIVE_QUERIES
  )
    throw new Error(
      `game cost contract: "${gameId}" liveMultiplayerMoveMaxPlanetScaleQueries must be 1..${String(MAX_HIDDEN_STATE_LIVE_QUERIES)}`
    );
}

export function defaultGameCostContract(
  plugin: AnyGameRegistration,
  exceptions: readonly GameCostException[] = HIDDEN_INFORMATION_COST_EXCEPTIONS
): GameCostProfile {
  const exception = indexExceptions(exceptions).get(plugin.id);
  if (exception === undefined) {
    return {
      gameId: plugin.id,
      classification: 'zero-cost-default',
      budget: GAME_COST_PROFILE,
      exception: null,
    };
  }
  if (!hasHiddenGameState(plugin))
    throw new Error(
      `game cost contract: "${plugin.id}" claims a hidden-state exception without private setup or hands`
    );
  assertExceptionMetadata(exception);
  assertExceptionBudget(exception);
  return {
    gameId: plugin.id,
    classification: 'hidden-state-exception',
    budget: exception.budget,
    exception,
  };
}

export function assertGameCostContracts(
  definitions: readonly AnyGameRegistration[],
  exceptions: readonly GameCostException[] = HIDDEN_INFORMATION_COST_EXCEPTIONS
): readonly GameCostProfile[] {
  return definitions.map((plugin) =>
    defaultGameCostContract(plugin, exceptions)
  );
}

export function assertCompleteCostExceptions(
  definitions: readonly AnyGameRegistration[],
  exceptions: readonly GameCostException[] = HIDDEN_INFORMATION_COST_EXCEPTIONS
): void {
  const byGameId = indexExceptions(exceptions);
  if (byGameId.size !== exceptions.length)
    throw new Error(
      'game cost contract: duplicate gameId in HIDDEN_INFORMATION_COST_EXCEPTIONS'
    );
  const registered = new Set(definitions.map((plugin) => plugin.id));
  for (const exception of exceptions) {
    if (!registered.has(exception.gameId))
      throw new Error(
        `game cost contract: stale hidden-state exception for unregistered game "${exception.gameId}"`
      );
  }
}
