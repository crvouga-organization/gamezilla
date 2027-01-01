import { present } from '@platform/assert-shared/present';
import {
  CancelScheduleEffect,
  ROOM_SCHEDULER_IDENTITY,
  ScheduleEffect,
} from '@platform/room-shared/builtin';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type {
  HandleResult,
  RoomEffect,
  RoomState,
} from '@platform/room-shared/types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { SimulationResult } from '@platform/turn-game-shared/game-simulation';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { GameCommandContext } from '@product/spaces-shared/game';
import { spaceSeatMemberIds } from '@product/spaces-shared/space-members-messages';
import { gameSessionCreatorCan } from './game-session-creator-permission';
import { soloGameSession } from './game-session-local';
import { finishGameSession } from './game-session-play';
import { changedGameSessions, refuseGameSession } from './game-session-result';
import {
  type GameSession,
  type GameSessions,
  GameSessionsAttr,
} from './game-session-state';
import {
  simulationAbsenceWinner,
  simulationAwaitsAbsence,
} from './simulation-absence';
import { simulationCommandKey } from './simulation-command-state';
import {
  staleSimulationCheckpoint,
  validSimulationCheckpoint,
} from './simulation-session-checkpoint';
import {
  ExpireSimulation,
  type LocalSimulationCheckpoint,
  SIMULATION_DISCONNECT_SCHEDULE,
  type SimulationCheckpoint,
  type SimulationExpiry,
} from './simulation-session-state';

export function simulationCustomEffects(
  game: GameSession | null
): readonly RoomEffect[] {
  const execution = game?.execution;
  return simulationAwaitsAbsence(execution)
    ? [
        ScheduleEffect({
          id: SIMULATION_DISCONNECT_SCHEDULE,
          at: execution.expiresAt,
          payload: ExpireSimulation({
            gameId: present(game, 'game').id,
            epoch: execution.epoch,
            expiresAt: execution.expiresAt,
          }),
        }),
      ]
    : [CancelScheduleEffect({ id: SIMULATION_DISCONNECT_SCHEDULE })];
}

function recordSimulationGames(
  games: GameSessions,
  ctx: GameCommandContext,
  rules: TurnGames
): HandleResult {
  const changed = changedGameSessions(games, ctx, rules);
  return changed.ok
    ? {
        ...changed,
        effects: [
          ...(changed.effects ?? []),
          ...simulationCustomEffects(games.current),
        ],
      }
    : changed;
}

function runningCheckpointGame(
  game: GameSession | null,
  checkpoint: SimulationCheckpoint
): GameSession | null {
  if (game === null || game.id !== checkpoint.gameId) return null;
  return game.status === 'active' ? game : null;
}

function decodedLiveState(
  game: GameSession,
  checkpoint: SimulationCheckpoint,
  rules: TurnGames
) {
  const positionRules = rules.forPosition(game.fen);
  const simulation = rules.simulation(positionRules.id);
  const decoded = simulation?.codec.decode(checkpoint.position);
  if (
    simulation === undefined ||
    decoded == null ||
    !positionRules.recognizes(checkpoint.position)
  )
    return null;
  return { simulation, decoded };
}

function checkpointedGameSession(
  game: GameSession,
  checkpoint: SimulationCheckpoint,
  result: SimulationResult | null,
  ctx: GameCommandContext
): GameSession {
  const execution = {
    ...checkpoint.execution,
    phase:
      result === null ? checkpoint.execution.phase : ('completed' as const),
    expiresAt: result === null ? checkpoint.execution.expiresAt : null,
  };
  const recorded: GameSession = {
    ...game,
    fen: checkpoint.position,
    execution,
    revision: game.revision + 1,
  };
  if (result !== null)
    return finishGameSession(
      recorded,
      result.winner === 'draw'
        ? 'draw'
        : `${result.winner} wins by ${result.reason}`,
      ctx.ts
    );
  if (execution.phase === 'abandoned')
    return finishGameSession(recorded, 'cancelled', ctx.ts);
  return recorded;
}

export function checkpointRoomSimulation(
  state: RoomState,
  ctx: GameCommandContext,
  checkpoint: SimulationCheckpoint,
  rules: TurnGames
): HandleResult {
  if (ctx.identity !== ROOM_SERVICE_IDENTITY)
    return refuseGameSession('only the game authority records live state');
  const games = GameSessionsAttr.from(state);
  const game = runningCheckpointGame(games.current, checkpoint);
  if (game === null) return refuseGameSession('this game is no longer running');
  if (staleSimulationCheckpoint(game.execution, checkpoint))
    return recordSimulationGames(games, ctx, rules);
  if (!validSimulationCheckpoint(game.execution, checkpoint))
    return refuseGameSession('this live state belongs to an earlier game');
  const live = decodedLiveState(game, checkpoint, rules);
  if (live === null) return refuseGameSession('invalid live game state');
  if (
    simulationCommandKey(live.simulation, game.fen) !==
    simulationCommandKey(live.simulation, checkpoint.position)
  )
    return recordSimulationGames(games, ctx, rules);
  const result = live.simulation.result(live.decoded);
  if (result === null && checkpoint.execution.phase === 'completed')
    return refuseGameSession('the game has not finished');
  const next = checkpointedGameSession(game, checkpoint, result, ctx);
  return recordSimulationGames({ ...games, current: next }, ctx, rules);
}

export function checkpointLocalSimulation(
  state: RoomState,
  ctx: GameCommandContext,
  checkpoint: LocalSimulationCheckpoint,
  rules: TurnGames
): HandleResult {
  const game = GameSessionsAttr.from(state).current;
  if (
    game === null ||
    !gameSessionCreatorCan(
      game,
      ctx.identity,
      PERMISSION.gameSessionRunLocal
    ) ||
    !spaceSeatMemberIds(state).includes(ctx.identity) ||
    !soloGameSession(game, rules)
  )
    return refuseGameSession('only the creator records a game on this device');
  if (
    checkpoint.execution.missing.length !== 0 ||
    checkpoint.execution.expiresAt !== null
  )
    return refuseGameSession(
      'a game on this device cannot claim another person is away'
    );
  return checkpointRoomSimulation(
    state,
    {
      ...ctx,
      identity: ROOM_SERVICE_IDENTITY,
      ts: Math.min(ctx.ts, checkpoint.at),
    },
    checkpoint,
    rules
  );
}

function awaitedRoomExpiry(
  game: GameSession | null,
  expiry: SimulationExpiry,
  now: number
) {
  if (game === null) return null;
  const execution = game.execution;
  if (
    game.status !== 'active' ||
    execution === undefined ||
    game.id !== expiry.gameId ||
    execution.epoch !== expiry.epoch ||
    !simulationAwaitsAbsence(execution) ||
    execution.expiresAt !== expiry.expiresAt ||
    now < expiry.expiresAt
  )
    return null;
  return { game, execution };
}

export function expireRoomSimulation(
  state: RoomState,
  ctx: GameCommandContext,
  expiry: SimulationExpiry,
  rules: TurnGames
): HandleResult {
  if (ctx.identity !== ROOM_SCHEDULER_IDENTITY)
    return refuseGameSession(
      'only the game authority ends an interrupted game'
    );
  const games = GameSessionsAttr.from(state);
  const due = awaitedRoomExpiry(games.current, expiry, ctx.ts);
  if (due === null)
    return refuseGameSession('this interruption is no longer current');
  const { game, execution } = due;
  const winner = simulationAbsenceWinner(game.sides, execution.missing);
  const abandoned = winner === null;
  const outcome = abandoned
    ? 'cancelled'
    : `${winner} wins because the opponent stayed away`;
  const next = finishGameSession(
    {
      ...game,
      execution: {
        ...execution,
        phase: abandoned ? 'abandoned' : 'completed',
        expiresAt: null,
      },
    },
    outcome,
    ctx.ts
  );
  return recordSimulationGames({ ...games, current: next }, ctx, rules);
}
