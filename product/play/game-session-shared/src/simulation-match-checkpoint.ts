import type { Message } from '@platform/message-shared/message';
import {
  CancelScheduleEffect,
  ROOM_SCHEDULER_IDENTITY,
  ScheduleEffect,
} from '@platform/room-shared/builtin';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type {
  HandleResult,
  RoomCommandAdmission,
  RoomEffect,
  RoomError,
  RoomState,
} from '@platform/room-shared/types';
import {
  emitTamperRefusal,
  ROOM_ERROR_TYPE,
} from '@platform/room-shared/types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { SimulationResult } from '@platform/turn-game-shared/game-simulation';
import {
  bothHaveMoved,
  endMultiplayerGame,
  type MultiplayerGame,
} from '@product/game-matchmaking-shared/game-state';
import {
  decideMatchIntent,
  isDoAuthoritativeTurnGame,
  MATCH_NOT_IN_ROOM,
  multiplayerGameFromRoom,
} from '@product/game-matchmaking-shared/match-intent';
import {
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
} from '@product/game-matchmaking-shared/match-room';
import {
  computerPlays,
  matchTurnLimit,
} from '@product/game-matchmaking-shared/match-turn-limit';
import {
  settleMultiplayerClock,
  stopMultiplayerClock,
} from '@product/game-matchmaking-shared/multiplayer-clock';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import {
  multiplayerSideOf,
  multiplayerSides,
} from '@product/game-matchmaking-shared/multiplayer-roster';
import {
  readMatchSeatControls,
  SubmitMatchDecision,
  type SubmitMatchDecisionPayload,
} from '@product/game-matchmaking-shared/simulation-execution';
import {
  SpaceDeviceControlAttr,
  spaceDeviceControlFor,
} from '@product/spaces-device-shared/space-device-state';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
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
  SIMULATION_DISCONNECT_SCHEDULE,
  type SimulationCheckpoint,
  type SimulationExpiry,
} from './simulation-session-state';

function refusal(reason: string, code?: string): RoomError {
  return {
    type: ROOM_ERROR_TYPE.conflict,
    reason,
    ...(code === undefined ? {} : { code }),
  };
}
export function refuseMatchSimulation(
  reason: string,
  code?: string
): HandleResult {
  return { ok: false, error: refusal(reason, code) };
}

export function simulationMatchEffects(
  game: MatchRoomGame | null
): readonly RoomEffect[] {
  const execution = game?.execution;
  return game?.outcome === 'ongoing' && simulationAwaitsAbsence(execution)
    ? [
        ScheduleEffect({
          id: SIMULATION_DISCONNECT_SCHEDULE,
          at: execution.expiresAt,
          payload: ExpireSimulation({
            gameId: game.id,
            epoch: execution.epoch,
            expiresAt: execution.expiresAt,
          }),
        }),
      ]
    : [CancelScheduleEffect({ id: SIMULATION_DISCONNECT_SCHEDULE })];
}

const UNCHANGED: HandleResult = { ok: true, events: [] };

function ongoingCheckpointRefusal(
  game: MatchRoomGame,
  checkpoint: SimulationCheckpoint
): HandleResult | null {
  if (game.outcome !== 'ongoing') return UNCHANGED;
  if (staleSimulationCheckpoint(game.execution, checkpoint)) return UNCHANGED;
  if (!validSimulationCheckpoint(game.execution, checkpoint))
    return refuseMatchSimulation('this live state belongs to an earlier game');
  return null;
}

function advanceMatchSimulation(
  game: MatchRoomGame,
  checkpoint: SimulationCheckpoint,
  result: SimulationResult | null
): HandleResult {
  if (result === null && checkpoint.execution.phase === 'completed')
    return refuseMatchSimulation('the game has not finished');
  const next: MatchRoomGame = {
    ...game,
    fen: checkpoint.position,
    revision: game.revision + 1,
    execution: checkpoint.execution,
    ...(result === null
      ? {}
      : { outcome: result.winner, reason: result.reason }),
    ...(checkpoint.execution.phase === 'abandoned'
      ? { outcome: 'aborted' as const, reason: 'simulation unavailable' }
      : {}),
  };
  return {
    ok: true,
    events: [MultiplayerGameChanged(next)],
    effects: simulationMatchEffects(next),
  };
}

export function checkpointMatchSimulation(
  state: RoomState,
  identity: string,
  checkpoint: SimulationCheckpoint,
  rules: TurnGames
): HandleResult {
  if (identity !== ROOM_SERVICE_IDENTITY)
    return refuseMatchSimulation('only the game authority records live state');
  const game = matchRoomGame(state);
  if (game === null || game.id !== checkpoint.gameId)
    return refuseMatchSimulation('this game is unavailable');
  const ongoing = ongoingCheckpointRefusal(game, checkpoint);
  if (ongoing !== null) return ongoing;
  const simulation = rules.simulation(rules.forPosition(game.fen).id);
  const decoded = simulation?.codec.decode(checkpoint.position);
  if (simulation === undefined || decoded == null)
    return refuseMatchSimulation('invalid live game state');
  if (
    simulationCommandKey(simulation, game.fen) !==
    simulationCommandKey(simulation, checkpoint.position)
  )
    return UNCHANGED;
  return advanceMatchSimulation(game, checkpoint, simulation.result(decoded));
}

function awaitedAbsenceExpiry(
  game: MatchRoomGame,
  expiry: SimulationExpiry,
  now: number
) {
  const execution = game.execution;
  if (
    game.id !== expiry.gameId ||
    game.outcome !== 'ongoing' ||
    !simulationAwaitsAbsence(execution) ||
    execution.epoch !== expiry.epoch ||
    execution.expiresAt !== expiry.expiresAt ||
    now < expiry.expiresAt
  )
    return null;
  return { game, execution };
}

export function expireMatchSimulation(
  state: RoomState,
  identity: string,
  expiry: SimulationExpiry,
  now: number
): HandleResult {
  if (identity !== ROOM_SCHEDULER_IDENTITY)
    return refuseMatchSimulation(
      'only the game authority ends an interrupted game'
    );
  const current = matchRoomGame(state);
  if (current === null)
    return refuseMatchSimulation('this game is unavailable');
  const due = awaitedAbsenceExpiry(current, expiry, now);
  if (due === null) return UNCHANGED;
  const { game, execution } = due;
  const roster = multiplayerGameFromRoom(game);
  const winner = simulationAbsenceWinner(
    multiplayerSides(roster),
    execution.missing
  );
  const abandoned = winner === null;
  const next: MatchRoomGame = {
    ...endMultiplayerGame(
      roster,
      winner ?? 'aborted',
      abandoned ? 'everyone stayed away' : 'opponent stayed away'
    ),
    execution: {
      ...execution,
      phase: abandoned ? 'abandoned' : 'completed',
      expiresAt: null,
    },
    revision: game.revision + 1,
  };
  return {
    ok: true,
    events: [MultiplayerGameChanged(next)],
    effects: simulationMatchEffects(next),
  };
}

const MATCH_DECISION_CONTROL_TIMEOUT_MS = 2_000;
const DEVICE_CONTROL_REASON = 'Use this device before changing the game.';
const DEVICE_CONTROL_CODE = 'MULTIPLAYER_DEVICE_CONTROL_CHANGED';

function refuseDeviceControl(reason: string): RoomError {
  emitTamperRefusal({
    code: 'match_decision_refused',
    layer: 'matchmaking',
    reason,
  });
  return {
    type: ROOM_ERROR_TYPE.conflict,
    code: DEVICE_CONTROL_CODE,
    reason: DEVICE_CONTROL_REASON,
  };
}

type DecisionCheck =
  | { readonly error: RoomError }
  | { readonly current: MatchRoomGame };

function checkGamePlayable(
  state: RoomState,
  payload: SubmitMatchDecisionPayload,
  rules: TurnGames
): DecisionCheck {
  const current = matchRoomGame(state);
  if (current === null || current.id !== payload.gameId)
    return { error: refusal('this game is unavailable', MATCH_NOT_IN_ROOM) };
  if (current.outcome !== 'ongoing')
    return {
      error: refusal('The multiplayer game is over.', 'CHESS_GAME_OVER'),
    };
  if (current.paused_at_ms !== null)
    return {
      error: refusal(
        'Multiplayer game is temporarily unavailable.',
        'CHESS_PLAY_UNAVAILABLE'
      ),
    };
  if (!isDoAuthoritativeTurnGame(current, rules))
    return { error: refusal('this game cannot run decisions in the room') };
  return { current };
}

function checkSeatDecisionAllowed(
  current: MatchRoomGame,
  payload: SubmitMatchDecisionPayload,
  identity: string,
  rules: TurnGames
): RoomError | null {
  const roster = multiplayerGameFromRoom(current);
  if (multiplayerSideOf(roster, identity) === null)
    return refusal('Only matched people can play.', 'CHESS_MATCHED_ONLY');
  if (computerPlays(roster, identity))
    return refusal(
      'A computer player is already playing your side.',
      'CHESS_SEAT_LEFT'
    );
  if (
    payload.kind === 'resign' &&
    matchTurnLimit(roster, rules) !== null &&
    bothHaveMoved(roster)
  )
    return refusal(
      'this game leaves seats outside the room',
      MATCH_NOT_IN_ROOM
    );
  return null;
}

function checkDecision(
  state: RoomState,
  payload: SubmitMatchDecisionPayload,
  identity: string,
  rules: TurnGames
): DecisionCheck {
  const playable = checkGamePlayable(state, payload, rules);
  if ('error' in playable) return playable;
  const seatError = checkSeatDecisionAllowed(
    playable.current,
    payload,
    identity,
    rules
  );
  return seatError === null ? playable : { error: seatError };
}

async function readSpaceState(
  readRoom: RoomCommandAdmission['readRoom'],
  timers: RoomCommandAdmission['timers'],
  spaceId: string
): Promise<RoomState | null> {
  if (readRoom === undefined) return null;
  const read = readRoom(`space:${spaceId}`);
  if (timers === undefined) return read.catch(() => null);
  const deadline = Promise.withResolvers<null>();
  let active = true;
  const timer = timers.setTimeout(() => {
    if (active) deadline.resolve(null);
  }, MATCH_DECISION_CONTROL_TIMEOUT_MS);
  try {
    return await Promise.race([read, deadline.promise]);
  } catch {
    return null;
  } finally {
    active = false;
    timers.clearTimeout(timer);
  }
}

function spaceMember(spaceState: RoomState, identity: string): boolean {
  if (SpaceMembersRoomAttr.stopped.from(spaceState)) return false;
  return (
    SpaceMembersRoomAttr.hostMemberId.from(spaceState) === identity ||
    Object.hasOwn(SpaceMembersRoomAttr.seats.from(spaceState), identity)
  );
}

function matchesControl(
  control: { readonly clientId: string; readonly token: string } | undefined,
  provided: SubmitMatchDecisionPayload['spaceControl'],
  commandClientId: string | undefined
): RoomError | null {
  if (
    !control ||
    !provided ||
    control.clientId !== provided.clientId ||
    control.token !== provided.token
  )
    return refuseDeviceControl('match decision device control mismatch');
  return commandClientId !== undefined && commandClientId !== provided.clientId
    ? refuseDeviceControl('match decision socket client mismatch')
    : null;
}

function checkSpaceDeviceControl(
  spaceState: RoomState,
  payload: SubmitMatchDecisionPayload,
  identity: string,
  commandClientId: string | undefined
): RoomError | null {
  if (!spaceMember(spaceState, identity))
    return refuseDeviceControl('match decision space membership mismatch');
  const control = spaceDeviceControlFor(spaceState, identity);
  const provided = payload.spaceControl;
  if (control === undefined && provided === undefined) {
    return SpaceDeviceControlAttr.initialized
      .from(spaceState)
      .includes(identity)
      ? refuseDeviceControl('match decision without active controlling device')
      : null;
  }
  return matchesControl(control, provided, commandClientId);
}

async function checkStandaloneDeviceControl(
  state: RoomState,
  payload: SubmitMatchDecisionPayload,
  identity: string,
  commandClientId: string | undefined
): Promise<RoomError | null> {
  const controls = readMatchSeatControls(state);
  const stored = Object.hasOwn(controls, identity)
    ? controls[identity]
    : undefined;
  const provided = payload.spaceControl;
  if (!stored || !provided)
    return refuseDeviceControl('match decision standalone control missing');
  if (stored.clientId !== provided.clientId)
    return refuseDeviceControl('match decision device control mismatch');
  if (commandClientId !== undefined && commandClientId !== provided.clientId)
    return refuseDeviceControl('match decision socket client mismatch');
  return (await hashControlToken(provided.token)) !== stored.tokenHash
    ? refuseDeviceControl('match decision device control mismatch')
    : null;
}

export async function admitMatchDecision(
  admission: RoomCommandAdmission<RoomState, Message, string>,
  rules: TurnGames
): Promise<RoomError | null> {
  if (!SubmitMatchDecision.is(admission.command.payload)) return null;
  const payload = admission.command.payload.payload;
  const checked = checkDecision(
    admission.state,
    payload,
    admission.identity,
    rules
  );
  if ('error' in checked) return checked.error;
  if (payload.spaceId === undefined)
    return checkStandaloneDeviceControl(
      admission.state,
      payload,
      admission.identity,
      admission.command.clientId
    );
  const spaceState = await readSpaceState(
    admission.readRoom,
    admission.timers,
    payload.spaceId
  );
  if (spaceState === null)
    return refuseDeviceControl('match decision space state unavailable');
  return checkSpaceDeviceControl(
    spaceState,
    payload,
    admission.identity,
    admission.command.clientId
  );
}

export function withDrawRevision(
  current: MatchRoomGame,
  stopped: MultiplayerGame
): MatchRoomGame {
  const drawChanged =
    (stopped.draw_offer_by ?? null) !== (current.draw_offer_by ?? null) ||
    (stopped.draw_votes ?? null) !== (current.draw_votes ?? null);
  return drawChanged
    ? { ...stopped, draw_revision: (current.draw_revision ?? 0) + 1 }
    : stopped;
}

function decisionResultEvents(
  current: MatchRoomGame,
  settled: MultiplayerGame,
  decided: MultiplayerGame,
  commandTs: number
): HandleResult {
  const stopped = stopMultiplayerClock(settled, decided, commandTs);
  if (stopped.outcome !== 'ongoing')
    return {
      ok: true,
      events: [
        MultiplayerGameChanged({ ...stopped, revision: current.revision + 1 }),
      ],
    };
  const next = withDrawRevision(current, stopped);
  return next === stopped
    ? { ok: true, events: [] }
    : { ok: true, events: [MultiplayerGameChanged(next)] };
}

export function submitDoTurnDecision(
  state: RoomState,
  command: {
    readonly payload: ReturnType<typeof SubmitMatchDecision>;
    readonly ts: number;
  },
  identity: string,
  rules: TurnGames
): HandleResult {
  const payload = command.payload.payload;
  const checked = checkDecision(state, payload, identity, rules);
  if ('error' in checked) return { ok: false, error: checked.error };
  const current = checked.current;
  const settled = settleMultiplayerClock(
    multiplayerGameFromRoom(current),
    command.ts,
    rules
  );
  const leaves = payload.kind === 'abort' || payload.kind === 'resign';
  const endedNow =
    current.outcome === 'ongoing' && settled.outcome !== 'ongoing';
  const kind: 'sync' | SubmitMatchDecisionPayload['kind'] =
    endedNow && leaves ? 'sync' : payload.kind;
  const intent = { kind, gameId: payload.gameId, actorId: identity };
  try {
    const decided = decideMatchIntent(settled, intent, {
      started: bothHaveMoved(settled),
      nowMs: command.ts,
      rules,
    });
    return decisionResultEvents(current, settled, decided, command.ts);
  } catch (error) {
    if (!(error instanceof MutationError)) throw error;
    return refuseMatchSimulation(error.message, error.code);
  }
}
