import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { Keyword } from '@platform/keyword-shared/keyword';
import { asKeyword } from '@platform/keyword-shared/keyword';
import type { Message } from '@platform/message-shared/message';
import type { RoomEffectHandler } from './handler';
import type { LiveRoomPorts, LiveRoomRuntime } from './runtime';

export type RoomState = Record<Keyword, unknown>;

export type RoomCommandPayload = Message;

export type RoomEvent = Message;

export type RoomEffect = Message;

export type RoomCommand<C extends RoomCommandPayload = RoomCommandPayload> = {
  id: string;
  ts: number;
  payload: C;
  readonly clientId?: string;
  readonly madeAt?: number;
};

export type RoomActor = {
  readonly id: string;
  readonly clientId: string;
};

export type LogEntry<E extends RoomEvent = RoomEvent> = {
  seq: number;
  event: E;
  actor?: RoomActor;
  ts?: number;
};

export const ROOM_ERROR_TYPE = {
  invalidCommand: asKeyword('room.error/invalid-command'),
  unauthorized: asKeyword('room.error/unauthorized'),
  conflict: asKeyword('room.error/conflict'),
  rateLimited: asKeyword('room.error/rate-limited'),
  internal: asKeyword('room.error/internal'),
} as const;

export const ROOM_ERROR_TYPES: ReadonlySet<Keyword> = new Set<Keyword>([
  ROOM_ERROR_TYPE.invalidCommand,
  ROOM_ERROR_TYPE.unauthorized,
  ROOM_ERROR_TYPE.conflict,
  ROOM_ERROR_TYPE.rateLimited,
  ROOM_ERROR_TYPE.internal,
]);

export type RoomError =
  | { type: typeof ROOM_ERROR_TYPE.invalidCommand; reason: string }
  | { type: typeof ROOM_ERROR_TYPE.unauthorized; reason: string }
  | { type: typeof ROOM_ERROR_TYPE.conflict; reason: string; code?: string }
  | { type: typeof ROOM_ERROR_TYPE.rateLimited }
  | { type: typeof ROOM_ERROR_TYPE.internal; reason?: string };

const SESSION_EXPIRED_REASON = 'session expired';

export function sessionExpired(): RoomError {
  return { type: ROOM_ERROR_TYPE.unauthorized, reason: SESSION_EXPIRED_REASON };
}

export function isSessionExpired(error: RoomError): boolean {
  return (
    error.type === ROOM_ERROR_TYPE.unauthorized &&
    'reason' in error &&
    error.reason === SESSION_EXPIRED_REASON
  );
}

export type HandleResult<E extends RoomEvent = RoomEvent> =
  | { ok: true; events: E[]; effects?: readonly RoomEffect[] }
  | { ok: false; error: RoomError };

const ROOM_MODULE_NAME_REGEX = /^[a-z]+(?:-[a-z]+)*$/;

declare const roomModuleNameBrand: unique symbol;

export type RoomModuleName = string & { readonly [roomModuleNameBrand]: true };

function isRoomModuleName(text: string): text is RoomModuleName {
  return ROOM_MODULE_NAME_REGEX.test(text);
}

export function parseRoomModuleName(raw: string): RoomModuleName | null {
  const trimmed = raw.trim();
  return isRoomModuleName(trimmed) ? trimmed : null;
}

export function assertRoomModuleName(raw: string): RoomModuleName {
  const parsed = parseRoomModuleName(raw);
  if (parsed === null) {
    throw new Error(
      `invalid room module name: ${JSON.stringify(raw)} — expected lowercase kebab-case letters only (e.g. "space", "chess-lobby")`
    );
  }
  return parsed;
}

export type RoomConnectionView =
  | { readonly mode: 'full' }
  | { readonly mode: 'authority' }
  | { readonly mode: 'dependent'; readonly reason: string }
  | { readonly mode: 'dependent-read'; readonly reason: string }
  | { readonly mode: 'presence'; readonly reason: string };

export type RoomCommandAdmission<
  S extends RoomState = RoomState,
  C extends RoomCommandPayload = RoomCommandPayload,
  Identity = unknown,
> = {
  readonly state: S;
  readonly command: RoomCommand<C>;
  readonly identity: Identity;
  readonly readRoom: ((topic: string) => Promise<RoomState>) | undefined;
  readonly timers: Timers | undefined;
};

export type RoomPresenceDetails = {
  readonly departed: readonly string[];
  readonly connectedAt: Readonly<Record<string, number>>;
};

export type RoomModule<
  S extends RoomState = RoomState,
  C extends RoomCommandPayload = RoomCommandPayload,
  E extends RoomEvent = RoomEvent,
  Identity = unknown,
> = {
  readonly name: RoomModuleName;
  isSingleUseOpening?(payload: RoomCommandPayload): boolean;
  initial(): S;
  authorizeCommand?(
    admission: RoomCommandAdmission<S, C, Identity>
  ): Promise<RoomError | null> | RoomError | null;
  decide(
    state: S,
    command: RoomCommand<C>,
    identity: Identity
  ): HandleResult<E>;
  reduce(state: S, event: E): S;
  audience?(event: E): readonly string[] | null;
  readonly groupedSaves?: {
    mayGroupIn?(state: S): boolean;
    mayWait(event: E): boolean;
    keepers(state: S): readonly string[];
  };
  hash(state: S): string;
  readonly effects: {
    recover(state: S): readonly RoomEffect[];
    readonly handlers: readonly RoomEffectHandler[];
  };
  readonly live?: {
    start(ports: LiveRoomPorts<C>): LiveRoomRuntime<S, C, Identity>;
  };
  readonly connections: {
    readonly schemaVersion?: string;
    view?(grants: readonly string[]): RoomConnectionView;
    knowsItsPeople?(state: S): boolean;
    presenceCommand?(
      state: S,
      present: readonly string[],
      roster?: readonly RoomActor[],
      authorities?: readonly string[],
      details?: RoomPresenceDetails
    ): C | null;
    presentActor?(actor: RoomActor): boolean;
    availabilityChange?(
      state: S,
      available: boolean,
      now: number
    ): {
      events: E[];
      effects?: readonly RoomEffect[];
    } | null;
  };
};

export type RoomTamperLayer =
  | 'wire'
  | 'gateway'
  | 'adapter'
  | 'room-server'
  | 'storage'
  | 'matchmaking'
  | 'direct-play';

export type RoomTamperCode =
  | 'missing_entries_unvalidated_return'
  | 'missing_entries_refused_return'
  | 'missing_entries_patience_already_armed'
  | 'take_back_out_of_bounds'
  | 'refusal_cap_reached'
  | 'session_expired_upgrade'
  | 'session_expired_socket'
  | 'dedup_cross_actor_probe'
  | 'welcome_internal_error'
  | 'rematch_depth_exceeded'
  | 'non_safe_integer_seq'
  | 'reserved_identity_rejected'
  | 'settled_match_mutation_blocked'
  | 'active_player_slot_conflict'
  | 'blocked_actor_match_room'
  | 'match_decision_refused'
  | 'match_grant_refused'
  | 'direct_play_downgrade_blocked'
  | 'direct_play_equivocation'
  | 'direct_play_tamper'
  | 'direct_play_ip_leak_blocked'
  | 'direct_play_signal_refused';

export type RoomTamperRefusal = {
  readonly code: RoomTamperCode;
  readonly layer: RoomTamperLayer;
  readonly reason: string;
  readonly count?: number;
};

export type RoomTamperSink = (event: RoomTamperRefusal) => void;

export function emitTamperRefusal(
  event: RoomTamperRefusal,
  sink?: RoomTamperSink
): void {
  assert.nonEmptyString(event.code, 'tamper refusal code must be non-empty');
  assert.nonEmptyString(
    event.reason,
    'tamper refusal reason must be non-empty'
  );
  if (sink !== undefined) {
    sink(event);
    return;
  }
  console.warn(
    JSON.stringify({
      event: 'match.tamper_refused',
      code: event.code,
      layer: event.layer,
      reason: event.reason,
      ...(event.count === undefined ? {} : { count: event.count }),
    })
  );
}
