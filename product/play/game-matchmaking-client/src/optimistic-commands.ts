import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import {
  bothHaveMoved,
  type MultiplayerGame,
} from '@product/game-matchmaking-shared/game-state';
import {
  isDoAuthoritativeTurnGame,
  MATCH_NOT_IN_ROOM,
} from '@product/game-matchmaking-shared/match-intent';
import {
  matchRoomGame,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { matchTurnLimit } from '@product/game-matchmaking-shared/match-turn-limit';
import { playMultiplayerMoveMutation } from '@product/game-matchmaking-shared/play-multiplayer-move-mutation';
import {
  type ClientMatchDecisionKind,
  SubmitMatchDecision,
} from '@product/game-matchmaking-shared/simulation-execution';
import { synchronizeLiveMatchMutation } from '@product/game-matchmaking-shared/synchronize-live-match-mutation';
import { isDailyTimeControl } from '@product/game-matchmaking-shared/time-control';
import { computeOptimisticMove } from './optimistic-matchmaking';
import type {
  OptimisticCommandPort,
  OptimisticReadPort,
} from './optimistic-search-coordinator';
import type { MatchRoomMovePort } from './optimistic-search-requests';
import { isControlledElsewhere } from './send-from-this-device';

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

async function syncIfEnded(
  room: MatchRoomMovePort,
  commands: OptimisticCommandPort,
  gameId: string
): Promise<void> {
  const latest = matchRoomGame(room.state.read());
  if (latest !== null && latest.id === gameId && latest.outcome !== 'ongoing') {
    await commands
      .send(synchronizeLiveMatchMutation, {
        gameId,
        requestId: commands.requestId(),
      })
      .catch(() => undefined);
  }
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
  await syncIfEnded(room, commands, game.id);
  return true;
}

function isMissingRoomError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === MATCH_NOT_IN_ROOM
  );
}

function refusalReason(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'reason' in error &&
    typeof error.reason === 'string' &&
    error.reason.length > 0
  )
    return error.reason;
  return 'Multiplayer game could not accept that command.';
}

function decisionRefusal(
  result: { readonly kind: 'refused'; readonly error: unknown },
  gameId: string,
  commands: OptimisticCommandPort
): 'missing' | Error {
  if (isMissingRoomError(result.error)) return 'missing';
  const reason = refusalReason(result.error);
  commands.reportRefusal?.(reason, gameId);
  return new Error(reason);
}

function shouldUseDecisionRoom(
  game: MultiplayerGame,
  rules: TurnGames,
  kind: ClientMatchDecisionKind
): boolean {
  if (kind !== 'resign') return true;
  return !(matchTurnLimit(game, rules) !== null && bothHaveMoved(game));
}

function buildDecisionPayload(
  decision: {
    readonly gameId: string;
    readonly kind: ClientMatchDecisionKind;
  },
  control: {
    readonly spaceId?: string | undefined;
    readonly spaceControl?: {
      readonly clientId: string;
      readonly token: string;
    };
  }
) {
  return SubmitMatchDecision({
    gameId: decision.gameId,
    kind: decision.kind,
    ...(control.spaceId === undefined || control.spaceId.length === 0
      ? {}
      : { spaceId: control.spaceId }),
    ...(control.spaceControl === undefined
      ? {}
      : { spaceControl: control.spaceControl }),
  });
}

function isStandalone(control: { readonly spaceId?: string | undefined }) {
  return control.spaceId === undefined || control.spaceId.length === 0;
}

async function sendRoomDecision(
  room: MatchRoomMovePort,
  commands: OptimisticCommandPort,
  decision: {
    readonly gameId: string;
    readonly kind: ClientMatchDecisionKind;
  }
): Promise<'committed' | 'fallback'> {
  if (commands.control === undefined) return 'fallback';
  const control = await commands.control();
  if (isStandalone(control) && control.spaceControl === undefined)
    return 'fallback';
  const result = await room
    .command(buildDecisionPayload(decision, control))
    .wait();
  if (result.kind === 'committed') {
    await syncIfEnded(room, commands, decision.gameId);
    return 'committed';
  }
  if (result.kind !== 'refused') return 'fallback';
  if (isStandalone(control) && isControlledElsewhere(result.error))
    return 'fallback';
  const refusal = decisionRefusal(result, decision.gameId, commands);
  if (refusal === 'missing') return 'fallback';
  throw refusal;
}

export async function runOptimisticMatchDecision(
  reads: OptimisticReadPort,
  commands: OptimisticCommandPort,
  rules: TurnGames,
  action: {
    readonly kind: ClientMatchDecisionKind;
    readonly fallback: () => Promise<void>;
  }
): Promise<void> {
  const game = reads.rawGame();
  const room =
    game === null || !shouldUseDecisionRoom(game, rules, action.kind)
      ? null
      : readyAuthoritativeRoom(commands, game, rules);
  if (game === null || room === null) {
    await action.fallback();
    return;
  }
  const outcome = await sendRoomDecision(room, commands, {
    gameId: game.id,
    kind: action.kind,
  });
  if (outcome === 'fallback') await action.fallback();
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
    const spaceId = commands.spaceId();
    await commands.send(playMultiplayerMoveMutation, {
      ...(spaceId === undefined || spaceId.length === 0 ? {} : { spaceId }),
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

export function isMoveAnswered(
  sent: MultiplayerGame,
  now: MultiplayerGame | null
): boolean {
  return (
    now !== null &&
    now.id === sent.id &&
    now.turn === sent.turn &&
    now.revision >= sent.revision + 2
  );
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
