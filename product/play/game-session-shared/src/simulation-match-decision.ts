import type { Message } from '@platform/message-shared/message';
import type {
  HandleResult,
  RoomCommandAdmission,
  RoomError,
  RoomState,
} from '@platform/room-shared/types';
import { emitTamperRefusal, ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import {
  bothHaveMoved,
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
  SubmitMatchDecision,
  type SubmitMatchDecisionPayload,
} from '@product/game-matchmaking-shared/match-room-decision';
import {
  computerPlays,
  matchTurnLimit,
} from '@product/game-matchmaking-shared/match-turn-limit';
import {
  settleMultiplayerClock,
  stopMultiplayerClock,
} from '@product/game-matchmaking-shared/multiplayer-clock';
import { multiplayerSideOf } from '@product/game-matchmaking-shared/multiplayer-roster';
import {
  SpaceDeviceControlAttr,
  spaceDeviceControlFor,
} from '@product/spaces-device-shared/space-device-state';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { refuseMatchSimulation } from './simulation-match-checkpoint';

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

function decisionError(
  state: RoomState,
  payload: SubmitMatchDecisionPayload,
  identity: string,
  rules: TurnGames
): RoomError | null {
  const current = matchRoomGame(state);
  if (current === null || current.id !== payload.gameId)
    return {
      type: ROOM_ERROR_TYPE.conflict,
      code: MATCH_NOT_IN_ROOM,
      reason: 'this game is unavailable',
    };
  if (current.outcome !== 'ongoing')
    return {
      type: ROOM_ERROR_TYPE.conflict,
      code: 'CHESS_GAME_OVER',
      reason: 'The multiplayer game is over.',
    };
  if (current.paused_at_ms !== null)
    return {
      type: ROOM_ERROR_TYPE.conflict,
      code: 'CHESS_PLAY_UNAVAILABLE',
      reason: 'Multiplayer game is temporarily unavailable.',
    };
  if (!isDoAuthoritativeTurnGame(current, rules))
    return {
      type: ROOM_ERROR_TYPE.conflict,
      reason: 'this game cannot run decisions in the room',
    };
  const roster = multiplayerGameFromRoom(current);
  if (multiplayerSideOf(roster, identity) === null)
    return {
      type: ROOM_ERROR_TYPE.conflict,
      code: 'CHESS_MATCHED_ONLY',
      reason: 'Only matched people can play.',
    };
  if (computerPlays(roster, identity))
    return {
      type: ROOM_ERROR_TYPE.conflict,
      code: 'CHESS_SEAT_LEFT',
      reason: 'A computer player is already playing your side.',
    };
  if (
    payload.kind === 'resign' &&
    matchTurnLimit(roster, rules) !== null &&
    bothHaveMoved(roster)
  )
    return {
      type: ROOM_ERROR_TYPE.conflict,
      code: MATCH_NOT_IN_ROOM,
      reason: 'this game leaves seats outside the room',
    };
  return null;
}

async function readSpaceState(
  readRoom: RoomCommandAdmission['readRoom'],
  timers: RoomCommandAdmission['timers'],
  spaceId: string
): Promise<RoomState | null> {
  if (readRoom === undefined) return null;
  if (timers === undefined) {
    try {
      return await readRoom(`space:${spaceId}`);
    } catch {
      return null;
    }
  }
  const deadline = Promise.withResolvers<null>();
  let active = true;
  const timer = timers.setTimeout(() => {
    if (active) deadline.resolve(null);
  }, MATCH_DECISION_CONTROL_TIMEOUT_MS);
  try {
    return await Promise.race([readRoom(`space:${spaceId}`), deadline.promise]);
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
    return SpaceDeviceControlAttr.initialized.from(spaceState).includes(identity)
      ? refuseDeviceControl('match decision without active controlling device')
      : null;
  }
  if (
    control === undefined ||
    provided === undefined ||
    control.clientId !== provided.clientId ||
    control.token !== provided.token
  )
    return refuseDeviceControl('match decision device control mismatch');
  if (commandClientId !== undefined && commandClientId !== provided.clientId)
    return refuseDeviceControl('match decision socket client mismatch');
  return null;
}

export async function admitMatchDecision(
  admission: RoomCommandAdmission<RoomState, Message, string>,
  rules: TurnGames
): Promise<RoomError | null> {
  if (!SubmitMatchDecision.is(admission.command.payload)) return null;
  const payload = admission.command.payload.payload;
  const localRefusal = decisionError(
    admission.state,
    payload,
    admission.identity,
    rules
  );
  if (localRefusal !== null) return localRefusal;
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
  const refusal = decisionError(state, payload, identity, rules);
  if (refusal !== null) return { ok: false, error: refusal };
  const current = matchRoomGame(state);
  if (current === null)
    return refuseMatchSimulation('this game is unavailable', MATCH_NOT_IN_ROOM);
  const base = multiplayerGameFromRoom(current);
  const settled = settleMultiplayerClock(base, command.ts, rules);
  const leaves = payload.kind === 'abort' || payload.kind === 'resign';
  const endedNow =
    current.outcome === 'ongoing' && settled.outcome !== 'ongoing';
  const intent =
    endedNow && leaves
      ? { kind: 'sync' as const, gameId: payload.gameId, actorId: identity }
      : { kind: payload.kind, gameId: payload.gameId, actorId: identity };
  try {
    const decided = decideMatchIntent(settled, intent, {
      started: bothHaveMoved(settled),
      nowMs: command.ts,
      rules,
    });
    if (decided === settled) return { ok: true, events: [] };
    const stopped = stopMultiplayerClock(settled, decided, command.ts);
    if (stopped.outcome !== 'ongoing') {
      return {
        ok: true,
        events: [
          MultiplayerGameChanged({
            ...stopped,
            revision: current.revision + 1,
          }),
        ],
      };
    }
    const next = withDrawRevision(current, stopped);
    if (next === stopped) return { ok: true, events: [] };
    return { ok: true, events: [MultiplayerGameChanged(next)] };
  } catch (error) {
    if (!(error instanceof MutationError)) throw error;
    return refuseMatchSimulation(error.message, error.code);
  }
}
