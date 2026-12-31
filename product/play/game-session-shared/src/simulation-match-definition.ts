import type { Message } from '@platform/message-shared/message';
import type {
  LiveRoomPorts,
  LiveRoomRuntime,
} from '@platform/room-shared/runtime';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type {
  HandleResult,
  RoomModule,
  RoomState,
} from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type {
  GameSide,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import type { SimulationExecution } from '@platform/turn-game-shared/simulation-execution';
import { playMultiplayerMove } from '@product/game-matchmaking-shared/game';
import {
  bothHaveMoved,
  type MultiplayerGame,
  type MultiplayerOutcome,
} from '@product/game-matchmaking-shared/game-state';
import {
  DecideMultiplayerGame,
  decideMatchIntent,
  encodePgnDelta,
  isDoAuthoritativeTurnGame,
  MATCH_NOT_IN_ROOM,
  multiplayerGameFromRoom,
} from '@product/game-matchmaking-shared/match-intent';
import {
  type MatchPresence,
  matchPresence,
} from '@product/game-matchmaking-shared/match-presence';
import {
  MATCH_GAME_KEY,
  MatchMoveApplied,
  type MatchMoveAppliedPayload,
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomModule,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { SubmitMatchDecision } from '@product/game-matchmaking-shared/match-room-decision';
import {
  settleMultiplayerClock,
  stopMultiplayerClock,
} from '@product/game-matchmaking-shared/multiplayer-clock';
import {
  multiplayerOwner,
  multiplayerSideOf,
  multiplayerSides,
} from '@product/game-matchmaking-shared/multiplayer-roster';
import { RequestSimulationSnapshot } from '@product/game-simulation-shared/simulation-messages';
import {
  checkpointMatchSimulation,
  expireMatchSimulation,
  refuseMatchSimulation,
  simulationMatchEffects,
} from './simulation-match-checkpoint';
import { MatchSimulationControl } from './simulation-match-control';
import {
  admitMatchDecision,
  submitDoTurnDecision,
  withDrawRevision,
} from './simulation-match-decision';
import { SubmitMatchSimulationInput } from './simulation-match-input';
import { SessionSimulation } from './simulation-session-runtime';
import {
  CheckpointSimulation,
  ExpireSimulation,
} from './simulation-session-state';
import type { SimulationSessionView } from './simulation-session-view';
import {
  simulationFailed,
  simulationInputProcessingMeasures,
  simulationMeasures,
} from './simulation-telemetry';

function sameOptional<T>(
  left: T | null | undefined,
  right: T | null | undefined
): boolean {
  return (left ?? null) === (right ?? null);
}

function buildMoveApplied(
  before: MatchRoomGame,
  after: MultiplayerGame
): MatchMoveAppliedPayload {
  const { pgnDelta, pgnMode } = encodePgnDelta(before.pgn, after.pgn);
  return {
    id: after.id,
    revision: after.revision,
    fen: after.fen,
    pgnDelta,
    ...(pgnMode === undefined ? {} : { pgnMode }),
    turn: after.turn,
    outcome: after.outcome,
    ...(sameOptional(after.winners, before.winners)
      ? {}
      : { winners: after.winners }),
    reason: after.reason,
    ...(sameOptional(after.white_ms, before.white_ms)
      ? {}
      : { white_ms: after.white_ms }),
    ...(sameOptional(after.black_ms, before.black_ms)
      ? {}
      : { black_ms: after.black_ms }),
    ...(sameOptional(after.red_ms, before.red_ms)
      ? {}
      : { red_ms: after.red_ms }),
    ...(sameOptional(after.blue_ms, before.blue_ms)
      ? {}
      : { blue_ms: after.blue_ms }),
    ...(sameOptional(after.clock_at_ms, before.clock_at_ms)
      ? {}
      : { clock_at_ms: after.clock_at_ms }),
    ...(sameOptional(after.draw_offer_by, before.draw_offer_by)
      ? {}
      : { draw_offer_by: after.draw_offer_by }),
    ...(sameOptional(after.draw_votes, before.draw_votes)
      ? {}
      : { draw_votes: after.draw_votes }),
  };
}

function submitDoTurnMove(
  state: RoomState,
  command: {
    readonly payload: ReturnType<typeof SubmitMatchMove>;
    readonly ts: number;
  },
  identity: string,
  rules: TurnGames
): HandleResult {
  const current = matchRoomGame(state);
  const { gameId, revision, uci } = command.payload.payload;
  if (current === null || current.id !== gameId)
    return refuseMatchSimulation('this game is unavailable', MATCH_NOT_IN_ROOM);
  if (current.outcome !== 'ongoing')
    return refuseMatchSimulation(
      'The multiplayer game is over.',
      'CHESS_GAME_OVER'
    );
  if (current.paused_at_ms !== null)
    return refuseMatchSimulation(
      'Multiplayer game is temporarily unavailable.',
      'CHESS_PLAY_UNAVAILABLE'
    );
  if (!isDoAuthoritativeTurnGame(current, rules))
    return refuseMatchSimulation('this game cannot run moves in the room');
  const roster = multiplayerGameFromRoom(current);
  if (multiplayerSideOf(roster, identity) === null)
    return refuseMatchSimulation(
      'Only matched people can play.',
      'CHESS_MATCHED_ONLY'
    );
  try {
    const moved = playMultiplayerMove(
      roster,
      {
        actorId: identity,
        revision,
        uci,
        nowMs: command.ts,
        setups: null,
        hidden: null,
      },
      rules
    );
    return {
      ok: true,
      events: [MatchMoveApplied(buildMoveApplied(current, moved.game))],
    };
  } catch (error) {
    if (!(error instanceof MutationError)) throw error;
    return refuseMatchSimulation(error.message, error.code);
  }
}

function decideDoTurnMatch(
  current: MatchRoomGame,
  message: ReturnType<typeof DecideMultiplayerGame>,
  rules: TurnGames,
  at: { readonly nowMs: number; readonly presence: MatchPresence }
): HandleResult {
  const { nowMs, presence } = at;
  const base = multiplayerGameFromRoom(current);
  const settled = settleMultiplayerClock(base, nowMs, rules);
  const leaves =
    message.payload.kind === 'abort' || message.payload.kind === 'resign';
  const endedNow =
    current.outcome === 'ongoing' && settled.outcome !== 'ongoing';
  const intent =
    endedNow && leaves
      ? { ...message.payload, kind: 'sync' as const }
      : message.payload;
  try {
    const decided = decideMatchIntent(settled, intent, {
      started: bothHaveMoved(settled),
      nowMs,
      rules,
      presence,
    });
    if (intent.kind === 'move')
      return {
        ok: true,
        events: [MatchMoveApplied(buildMoveApplied(current, decided))],
      };
    const stopped = stopMultiplayerClock(settled, decided, nowMs);
    const next =
      stopped.outcome === 'ongoing'
        ? withDrawRevision(current, stopped)
        : stopped;
    return { ok: true, events: [MultiplayerGameChanged(next)] };
  } catch (error) {
    if (!(error instanceof MutationError)) throw error;
    return refuseMatchSimulation(error.message, error.code);
  }
}

function selectMatchSimulation(
  state: RoomState,
  rules: TurnGames
): SimulationSessionView | null {
  const game = matchRoomGame(state);
  if (game === null) return null;
  const simulation = rules.simulation(rules.forPosition(game.fen).id);
  if (simulation === undefined) return null;
  const roster = multiplayerGameFromRoom(game);
  return {
    id: game.id,
    active: game.outcome === 'ongoing',
    available: game.paused_at_ms === null,
    position: game.fen,
    simulation,
    execution: game.execution,
    controllers: new Map<GameSide, string>(
      multiplayerSides(roster).map((side) => [
        side,
        multiplayerOwner(roster, side),
      ])
    ),
    bots: [],
  };
}

function settledExecution(
  execution: SimulationExecution,
  outcome: MultiplayerOutcome
): SimulationExecution {
  if (outcome === 'ongoing') return execution;
  return {
    ...execution,
    phase: outcome === 'aborted' ? 'abandoned' : 'completed',
    expiresAt: null,
  };
}

function decidedMatchGame(current: MatchRoomGame, decided: MultiplayerGame) {
  const execution = current.execution;
  return {
    ...decided,
    revision: current.revision + 1,
    ...(execution === undefined
      ? {}
      : { execution: settledExecution(execution, decided.outcome) }),
  };
}

function decideLiveMatch(
  state: RoomState,
  message: ReturnType<typeof DecideMultiplayerGame>,
  rules: TurnGames,
  nowMs: number
): HandleResult {
  const current = matchRoomGame(state);
  if (current === null)
    return refuseMatchSimulation('this game is unavailable', MATCH_NOT_IN_ROOM);
  const simulation = rules.simulation(rules.forPosition(current.fen).id);
  if (simulation === undefined) {
    if (isDoAuthoritativeTurnGame(current, rules))
      return decideDoTurnMatch(current, message, rules, {
        nowMs,
        presence: matchPresence(state),
      });
    return refuseMatchSimulation('this game has no live controls');
  }
  const decoded = simulation.codec.decode(current.fen);
  if (decoded == null)
    return refuseMatchSimulation('this game has no live controls');
  const result = simulation.result(decoded);
  try {
    const decided = decideMatchIntent(
      multiplayerGameFromRoom(
        result === null
          ? current
          : { ...current, outcome: result.winner, reason: result.reason }
      ),
      result === null ? message.payload : { ...message.payload, kind: 'sync' },
      { started: current.execution?.started === true, nowMs, rules }
    );
    const next = decidedMatchGame(current, decided);
    return {
      ok: true,
      events: [MultiplayerGameChanged(next)],
      effects: simulationMatchEffects(next),
    };
  } catch (error) {
    if (!(error instanceof MutationError)) throw error;
    return refuseMatchSimulation(error.message, error.code);
  }
}

function toldLiveMatch(
  current: MatchRoomGame,
  incoming: MatchRoomGame
): MatchRoomGame {
  if (incoming.revision < (current.record_revision ?? 0)) return current;
  return {
    ...incoming,
    record_revision: incoming.revision,
    fen: current.fen,
    pgn: current.pgn,
    revision: current.revision,
    turn: current.turn,
    outcome: current.outcome,
    reason: current.reason,
    draw_offer_by: current.draw_offer_by,
    draw_votes: current.draw_votes,
    execution: current.execution,
  };
}

function preserveIncomingSnapshot(
  current: MatchRoomGame,
  incoming: MatchRoomGame,
  rules: TurnGames
): MatchRoomGame | null {
  if (current.execution !== undefined) return toldLiveMatch(current, incoming);
  if (!isDoAuthoritativeTurnGame(current, rules) || current.id !== incoming.id)
    return null;
  if (
    current.revision > incoming.revision ||
    (current.outcome !== 'ongoing' && incoming.outcome === 'ongoing')
  )
    return current;
  return current.revision === incoming.revision &&
    incoming.outcome === 'ongoing'
    ? {
        ...incoming,
        draw_offer_by: current.draw_offer_by,
        draw_votes: current.draw_votes,
        ...(current.draw_revision === undefined
          ? {}
          : { draw_revision: current.draw_revision }),
      }
    : null;
}

function simulationMatchDecision(
  rules: TurnGames
): typeof matchRoomModule.decide {
  return (state, command, identity) => {
    if (SubmitMatchMove.is(command.payload))
      return submitDoTurnMove(
        state,
        { payload: command.payload, ts: command.ts },
        identity,
        rules
      );
    if (SubmitMatchDecision.is(command.payload))
      return submitDoTurnDecision(
        state,
        { payload: command.payload, ts: command.ts },
        identity,
        rules
      );
    if (CheckpointSimulation.is(command.payload))
      return checkpointMatchSimulation(
        state,
        identity,
        command.payload.payload,
        rules
      );
    if (ExpireSimulation.is(command.payload))
      return expireMatchSimulation(
        state,
        identity,
        command.payload.payload,
        command.ts
      );
    if (DecideMultiplayerGame.is(command.payload))
      return identity === ROOM_SERVICE_IDENTITY
        ? decideLiveMatch(state, command.payload, rules, command.ts)
        : refuseMatchSimulation(
            'only accepted mutations decide a multiplayer game'
          );
    const current = matchRoomGame(state);
    if (current !== null && MultiplayerGameChanged.is(command.payload)) {
      const preserved = preserveIncomingSnapshot(
        current,
        command.payload.payload,
        rules
      );
      if (preserved !== null)
        return matchRoomModule.decide(
          state,
          { ...command, payload: MultiplayerGameChanged(preserved) },
          identity
        );
    }
    return matchRoomModule.decide(state, command, identity);
  };
}

export function simulationMatchRoom(
  rules: TurnGames
): RoomModule<RoomState, Message, Message, string> {
  const hasSimulation = rules.games.some(
    (game) => game.simulation !== undefined
  );
  return {
    ...matchRoomModule,
    authorizeCommand: (admission) => admitMatchDecision(admission, rules),
    decide: simulationMatchDecision(rules),
    ...(hasSimulation
      ? {
          effects: {
            ...matchRoomModule.effects,
            recover: (state) => simulationMatchEffects(matchRoomGame(state)),
          },
          live: {
            start: (ports) => createControlledMatchSession(ports, rules),
          },
        }
      : {}),
  };
}

function createLiveMatchSession(
  ports: LiveRoomPorts<Message>,
  rules: TurnGames
): SessionSimulation {
  return new SessionSimulation(
    {
      clock: ports.clock,
      get timers() {
        return ports.timers;
      },
      broadcast: ports.broadcast,
      commitCommand: ports.commitCommand,
      enqueue: ports.enqueue,
      onError: (error) => {
        simulationFailed('matched');
        ports.onError(error);
      },
    },
    {
      persist: ports.saveLiveState,
      select: (state) => selectMatchSimulation(state, rules),
      checkpoint: (view, position, change) =>
        CheckpointSimulation({ gameId: view.id, position, ...change }),
      project: (state, position, execution) => {
        const game = matchRoomGame(state);
        return game === null
          ? state
          : {
              ...state,
              [MATCH_GAME_KEY]: { ...game, fen: position, execution },
            };
      },
      measure: simulationMeasures('matched'),
      inputProcessed: simulationInputProcessingMeasures('matched'),
    }
  );
}

function createControlledMatchSession(
  ports: LiveRoomPorts<Message>,
  rules: TurnGames
): LiveRoomRuntime<RoomState, Message, string> {
  const session = createLiveMatchSession(ports, rules);
  let controllers: ReadonlyMap<string, string> = new Map<GameSide, string>();
  const control = new MatchSimulationControl(ports, () =>
    session.resetInputs()
  );
  return {
    recoverCommand: (state, payload) => session.recoverCommand(state, payload),
    projectState: (state) => session.projectState(state),
    stateChanged: (state) => {
      const view = selectMatchSimulation(state, rules);
      controllers = view?.controllers ?? new Map<GameSide, string>();
      if (view?.active !== true) control.clear();
      session.stateChanged(state);
    },
    presenceChanged: (actors) => session.presenceChanged(actors),
    dispose() {
      control.dispose();
      session.dispose();
    },
    async receiveSignal(command, identity, actor) {
      if (RequestSimulationSnapshot.is(command.payload))
        return session.receiveSignal(command, identity);
      const payload = command.payload;
      if (
        !SubmitMatchSimulationInput.is(payload) ||
        payload.payload.clientId !== actor.clientId ||
        controllers.get(payload.payload.input.payload.playerId) !== identity ||
        !(await control.accept(identity, payload.payload))
      )
        return {
          type: ROOM_ERROR_TYPE.conflict,
          reason: 'this device no longer controls the source space',
        };
      return session.receiveSignal(
        { ...command, payload: payload.payload.input },
        identity
      );
    },
  };
}
