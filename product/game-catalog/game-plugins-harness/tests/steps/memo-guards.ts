import {
  GAME_SIDES,
  type GameSide,
} from '@platform/turn-game-shared/game-rules';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import type { GameSessionProbe } from '@product/game-session-harness/game-session-probe';
import {
  type GameSession,
  gameSessionSchema,
} from '@product/game-session-shared/game-session-state';

export type Guard<T> = (value: unknown) => value is T;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isString: Guard<string> = (value): value is string =>
  typeof value === 'string';

const isBoolean: Guard<boolean> = (value): value is boolean =>
  typeof value === 'boolean';

const isNumber: Guard<number> = (value): value is number =>
  typeof value === 'number';

function nullable<T>(guard: Guard<T>): Guard<T | null> {
  return (value): value is T | null => value === null || guard(value);
}

function arrayOf<T>(guard: Guard<T>): Guard<T[]> {
  return (value): value is T[] => {
    if (!Array.isArray(value)) return false;
    const items: readonly unknown[] = value;
    return items.every(guard);
  };
}

function recordOf<T>(guard: Guard<T>): Guard<Readonly<Record<string, T>>> {
  return (value): value is Readonly<Record<string, T>> =>
    isRecord(value) && Object.values(value).every(guard);
}

function oneOf<T extends string>(options: readonly T[]): Guard<T> {
  return (value): value is T => options.some((option) => option === value);
}

function objectOf<T extends object>(
  fields: {
    readonly [K in keyof T]-?: Guard<T[K]>;
  }
): Guard<T> {
  const table: Readonly<Record<string, Guard<unknown>>> = fields;
  return (value): value is T =>
    isRecord(value) &&
    Object.entries(table).every(([key, guard]) => guard(value[key]));
}

const isGameSession: Guard<GameSession> = (value): value is GameSession =>
  gameSessionSchema.safeParse(value).success;

const isGameSide: Guard<GameSide> = oneOf(GAME_SIDES);

const isMove = objectOf({ uci: isString, san: isString });

export const isMoveList = arrayOf(isMove);

export const isStringRecord = recordOf(isString);

export const isGameSessionProbe: Guard<GameSessionProbe> =
  objectOf<GameSessionProbe>({
    current: nullable(isGameSession),
    cancelled: nullable(isGameSession),
    history: arrayOf(isGameSession),
    myId: isString,
    members: arrayOf(isString),
    mySide: nullable(isGameSide),
    waiting: isBoolean,
    privateSetup: nullable(
      objectOf({ arranged: isString, own: nullable(isString) })
    ),
    ownHand: nullable(isString),
    ownCommitment: nullable(isString),
    away: recordOf(isNumber),
    error: isString,
    connected: isBoolean,
    settled: isNumber,
    displayFen: isString,
    reviewPly: isNumber,
    live: isBoolean,
    gates: recordOf(isBoolean),
    receipt: objectOf({
      request: isString,
      reason: isString,
      pending: isBoolean,
    }),
  });

const hasMatchedGameIds = objectOf({
  id: isString,
  white_id: isString,
  black_id: isString,
  fen: isString,
});

export function isMultiplayerGame(value: unknown): value is MultiplayerGame {
  return hasMatchedGameIds(value);
}
