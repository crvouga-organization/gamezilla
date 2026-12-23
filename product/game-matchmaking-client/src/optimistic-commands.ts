import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { isDoAuthoritativeTurnGame } from '@product/game-matchmaking-shared/match-intent';
import {
  matchRoomGame,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { playMultiplayerMoveMutation } from '@product/game-matchmaking-shared/play-multiplayer-move-mutation';
import { synchronizeLiveMatchMutation } from '@product/game-matchmaking-shared/synchronize-live-match-mutation';
import { isDailyTimeControl } from '@product/game-matchmaking-shared/time-control';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { computeOptimisticMove } from './optimistic-matchmaking';
import type {
  OptimisticCommandPort,
  OptimisticReadPort,
} from './optimistic-search-coordinator';
import type { MatchRoomMovePort } from './optimistic-search-requests';

export {
  type OptimisticCommandPort,
  type OptimisticReadPort,
  runOptimisticBegin,
  runOptimisticNewOpponent,
  runOptimisticStop,
} from './optimistic-search-coordinator';

function liveMatchRoom(
  commands: OptimisticCommandPort,
  game: MultiplayerGame
): MatchRoomMovePort | null {
  if (isDailyTimeControl(game.time_control)) return null;
  return commands.room?.() ?? null;
}

function readyAuthoritativeRoom(
  commands: OptimisticCommandPort,
  game: MultiplayerGame,
  rules: TurnGames
): MatchRoomMovePort | null {
  const room = liveMatchRoom(commands, game);
  if (room === null) return null;
  const status = room.status.read();
  if (!status.isConnected || !status.isSynced || status.closed) return null;
  const current = matchRoomGame(room.state.read());
  if (
    current === null ||
    current.id !== game.id ||
    current.revision < game.revision
  )
    return null;
  return isDoAuthoritativeTurnGame(game, rules) ? room : null;
}

async function submitRoomMove(
  room: MatchRoomMovePort,
  commands: OptimisticCommandPort,
  game: MultiplayerGame,
  uci: string
): Promise<boolean> {
  const result = await room
    .command(SubmitMatchMove({ gameId: game.id, revision: game.revision, uci }))
    .wait();
  if (result.kind !== 'committed') return false;
  const latest = matchRoomGame(room.state.read());
  if (
    latest !== null &&
    latest.id === game.id &&
    latest.outcome !== 'ongoing'
  ) {
    await commands
      .send(synchronizeLiveMatchMutation, {
        gameId: game.id,
        requestId: commands.requestId(),
      })
      .catch(() => undefined);
  }
  return true;
}

function applyOptimisticMovePatch(
  reads: OptimisticReadPort,
  commands: OptimisticCommandPort,
  move: {
    readonly game: MultiplayerGame;
    readonly rules: TurnGames;
    readonly uci: string;
  }
): number | null {
  const optimistic = commands.optimistic;
  if (optimistic === undefined || !commands.online()) return null;
  const next = computeOptimisticMove(
    move.game,
    { actorId: reads.myId(), uci: move.uci, nowMs: commands.now() },
    move.rules
  );
  if (next === null) return null;
  return optimistic.applyGame({
    kind: 'move',
    gameId: move.game.id,
    baseRevision: move.game.revision,
    next,
  });
}

async function submitMutationMove(
  commands: OptimisticCommandPort,
  game: MultiplayerGame,
  uci: string
): Promise<boolean> {
  try {
    await commands.send(playMultiplayerMoveMutation, {
      spaceId: commands.spaceId(),
      gameId: game.id,
      revision: game.revision,
      uci,
      requestId: commands.requestId(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function runOptimisticMove(
  reads: OptimisticReadPort,
  commands: OptimisticCommandPort,
  rules: TurnGames,
  uci: string
): Promise<{ readonly optimisticApplied: boolean; readonly ok: boolean }> {
  const game = reads.rawGame();
  if (game === null) return { optimisticApplied: false, ok: true };
  const token = applyOptimisticMovePatch(reads, commands, { game, rules, uci });
  const room = readyAuthoritativeRoom(commands, game, rules);
  const ok =
    room !== null
      ? await submitRoomMove(room, commands, game, uci)
      : await submitMutationMove(commands, game, uci);
  if (!ok && token !== null) commands.optimistic?.clearGame(token);
  return { optimisticApplied: token !== null, ok };
}

export async function sendWithGamePatch(
  commands: OptimisticCommandPort,
  apply: () => number | null,
  run: () => Promise<void>
): Promise<void> {
  const token = commands.online() ? apply() : null;
  try {
    await run();
  } catch (error) {
    if (token !== null) commands.optimistic?.clearGame(token);
    throw error;
  }
}
