import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { insertOutboxEvent } from '@pkgs/outbox-shared-ts/outbox';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { GAME_PLATFORM_NAMESPACE } from './durable-names';
import type { MultiplayerGame } from './game-state';
import { clockRunning, multiplayerDeadlineMs } from './multiplayer-clock';
import { multiplayerSides, multiplayerStoredClock } from './multiplayer-roster';
import { isDailyTimeControl } from './time-control';

const messages = createMessageNamespace(GAME_PLATFORM_NAMESPACE, 'outbox');

export const MultiplayerDeadline = messages(
  'multiplayer-deadline',
  (value: unknown): value is { readonly gameId: string } =>
    isPlainRecord(value) &&
    typeof value['gameId'] === 'string' &&
    value['gameId'].length > 0
);

const LIVE_MATCH_PROJECTION_MS = 5_000;
const LATE_END_MS = 60_000;

function earlyLookMs(game: MultiplayerGame, nowMs: number): number | null {
  const deadline = multiplayerDeadlineMs(game);
  if (
    deadline === null ||
    !clockRunning(game) ||
    isDailyTimeControl(game.time_control)
  )
    return null;
  const startedAt = game.clock_at_ms ?? 0;
  const shortest = Math.min(
    ...multiplayerSides(game).map((side) => multiplayerStoredClock(game, side))
  );
  const everyMs = Math.max(LATE_END_MS, shortest);
  assert.positive(everyMs, 'an early look needs a pause before the next');
  const looks = Math.floor(Math.max(0, nowMs - startedAt) / everyMs) + 1;
  const look = startedAt + looks * everyMs;
  return deadline - look > LATE_END_MS ? look : null;
}

async function scheduleAt(
  tx: SqlTx,
  game: MultiplayerGame,
  atMs: number,
  nowMs: number
): Promise<void> {
  await insertOutboxEvent(tx, {
    id: `chess.multiplayer-deadline:${JSON.stringify([game.id, atMs])}`,
    message: MultiplayerDeadline({ gameId: game.id }),
    nowIso: new Date(nowMs).toISOString(),
    availableAt: new Date(atMs),
  });
}

export async function scheduleEarlyLook(
  tx: SqlTx,
  game: MultiplayerGame,
  nowMs: number
): Promise<void> {
  const look = earlyLookMs(game, nowMs);
  if (look !== null) await scheduleAt(tx, game, look, nowMs);
}

export async function scheduleMultiplayerDeadline(
  tx: SqlTx,
  game: MultiplayerGame,
  nowMs: number
): Promise<void> {
  const deadline =
    game.outcome === 'ongoing' && game.turn === ''
      ? (Math.floor(nowMs / LIVE_MATCH_PROJECTION_MS) + 1) *
        LIVE_MATCH_PROJECTION_MS
      : multiplayerDeadlineMs(game);
  if (deadline === null) return;
  await Promise.all([
    scheduleAt(tx, game, deadline, nowMs),
    scheduleEarlyLook(tx, game, nowMs),
  ]);
}
