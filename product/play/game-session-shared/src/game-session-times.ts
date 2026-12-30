import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import type { RoomState } from '@platform/room-shared/types';
import { GAME_PLATFORM_NAMESPACE } from '@product/game-matchmaking-shared/durable-names';
import * as z from 'zod';
import {
  type GameSession,
  type GameSessionSide,
  GameSessionsAttr,
  gameSessionAwaitingSetup,
  gameSessionCommitting,
  gameSessionSideSchema,
} from './game-session-state';

const clockSchema = z
  .object({
    side: gameSessionSideSchema,
    spentMs: z.number().nonnegative(),
    remainingMs: z.number().nonnegative(),
  })
  .strict();
export type TurnTime = z.infer<typeof clockSchema>;
const schema = z.record(z.string(), z.array(clockSchema.nullable()));
type Times = z.infer<typeof schema>;
const known = new WeakMap<object, Times>();
const empty: Times = {};

function readTimes(value: unknown): Times {
  if (!value || typeof value !== 'object') return empty;
  const cached = known.get(value);
  if (cached) return cached;
  const parsed = schema.safeParse(value);
  const times = parsed.success ? parsed.data : empty;
  known.set(value, times);
  return times;
}
const ns = createAttrNamespace(GAME_PLATFORM_NAMESPACE, 'custom');
export const GameSessionTimesAttr = ns.json('turn-times', readTimes);

function turnTimestampsValid(before: GameSession, after: GameSession): boolean {
  return (
    before.turnStartedAt !== null &&
    before.turnStartedAt >= (before.startedAt ?? 0) &&
    after.turnStartedAt !== null &&
    after.turnStartedAt >= before.turnStartedAt
  );
}

function publicTurn(before: GameSession, after: GameSession) {
  return (
    before.status === 'active' &&
    before.minutes > 0 &&
    before.id === after.id &&
    !gameSessionCommitting(before) &&
    !gameSessionAwaitingSetup(before) &&
    before.committed.length === 0 &&
    turnTimestampsValid(before, after)
  );
}

export function recordedTime(
  before: GameSession,
  after: GameSession,
  baseline = before.remaining[before.turn]
): TurnTime | null {
  if (
    !publicTurn(before, after) ||
    after.moves.length !== before.moves.length + 1
  )
    return null;
  const side = before.turn;
  const remainingMs = after.remaining[side];
  const spentMs = baseline + before.increment * 1000 - remainingMs;
  if (spentMs < 0 || spentMs > baseline) return null;
  return { side, remainingMs, spentMs };
}

const pauseSchema = z
  .object({
    id: z.string(),
    ply: z.number().int().nonnegative(),
    side: gameSessionSideSchema,
    baseline: z.number().nonnegative(),
  })
  .strict();

const pausedClock = ns.json(
  'turn-before-pause',
  (value): z.infer<typeof pauseSchema> | { id: null } => {
    const parsed = pauseSchema.safeParse(value);
    return parsed.success ? parsed.data : { id: null };
  }
);

function startingBalance(state: RoomState, game: GameSession) {
  const paused = pausedClock.from(state);
  if (
    paused.id === game.id &&
    paused.ply === game.moves.length &&
    paused.side === game.turn
  )
    return paused.baseline;
  return game.remaining[game.turn];
}

function saveBeforePause(
  state: RoomState,
  before: GameSession,
  after: GameSession
) {
  if (
    before.turnStartedAt === null ||
    after.turnStartedAt !== null ||
    after.status !== 'active' ||
    gameSessionCommitting(before) ||
    gameSessionAwaitingSetup(before)
  )
    return {};
  return pausedClock({
    id: before.id,
    ply: before.moves.length,
    side: before.turn,
    baseline: startingBalance(state, before),
  });
}

export function trackTurn(
  state: RoomState,
  after: GameSession | null
): RoomState {
  const before = GameSessionsAttr.from(state).current;
  if (!before || !after || before.id !== after.id || before.minutes <= 0)
    return {};
  const count = before.moves.length;
  if (after.moves.length <= count) return saveBeforePause(state, before, after);
  const time = recordedTime(before, after, startingBalance(state, before));
  if (!time && count === 0) return {};
  const times = GameSessionTimesAttr.from(state);
  const existing = times[before.id];
  const line = Array.isArray(existing) ? existing.slice(0, count) : [];
  for (let ply = line.length; ply < after.moves.length - 1; ply++)
    line.push(null);
  line.push(time);
  const updated = { ...times, [before.id]: line };
  known.set(updated, updated);
  return GameSessionTimesAttr(updated);
}

export function gameSessionTimeLeft(
  game: GameSession,
  side: GameSessionSide,
  now: number
): number {
  const elapsed =
    game.status === 'active' &&
    !gameSessionCommitting(game) &&
    !gameSessionAwaitingSetup(game) &&
    game.turn === side &&
    game.turnStartedAt !== null
      ? Math.max(0, now - game.turnStartedAt)
      : 0;
  return Math.max(0, game.remaining[side] - elapsed);
}

export function gameSessionRemaining(
  game: GameSession,
  now: number
): GameSession['remaining'] {
  return {
    white: gameSessionTimeLeft(game, 'white', now),
    black: gameSessionTimeLeft(game, 'black', now),
    red: gameSessionTimeLeft(game, 'red', now),
    blue: gameSessionTimeLeft(game, 'blue', now),
  };
}
