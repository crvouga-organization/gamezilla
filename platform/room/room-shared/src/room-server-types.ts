import { assert } from '@platform/assert-shared/singleton';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { RoomEffectHandler } from './handler';
import type { RoomStorage } from './server-core-storage';
import type {
  RoomActor,
  RoomCommand,
  RoomCommandPayload,
  RoomEffect,
  RoomError,
  RoomEvent,
  RoomModule,
  RoomState,
} from './types';
import type { ClientToServerWire } from './wire';
import { ROOM_WIRE_KIND, WIRE_VERSION } from './wire';

export type RoomServerConfig<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
> = {
  readRoom?: ((topic: string) => Promise<RoomState>) | undefined;
  topic: string;
  module: RoomModule<S, C, E, Identity>;
  storage: RoomStorage;
  authorize?: (
    identity: Identity,
    topic: string,
    command: RoomCommand<C>,
    grants: readonly string[]
  ) => Promise<{ ok: true } | { ok: false; reason: string }>;
  clock: Clock;
  timers?: Timers;
  onError?: (error: unknown) => void;
  effectHandlers?: readonly RoomEffectHandler[];
  onKeepsEntries?: (connectionId: string) => void;
  onForgotten?: () => Promise<void>;
  onTamper?: RoomTamperSink;
};

type Sender = (payload: unknown) => void;

export type RoomConnection = {
  readonly id: string;
  readonly send: Sender;
  readonly actor: RoomActor;
  readonly view: import('./types').RoomConnectionView;
  readonly grants: readonly string[];
  readonly keepsEntries?: () => boolean;
  readonly close?: (code?: number, reason?: string) => void;
};

export type RoomPeer = {
  receive(raw: unknown): Promise<void>;
  close(): void;
};

export type RoomAttachment<Identity = string> = {
  readonly id: string;
  readonly actor: RoomActor & { readonly id: Identity };
  readonly send: RoomConnection['send'];
  readonly silent?: boolean;
  readonly grants?: readonly string[];
  readonly keepsEntries?: boolean;
  readonly close?: (code?: number, reason?: string) => void;
};

export const NO_GRANTS: readonly string[] = Object.freeze([]);

export type CommandFrame = Extract<
  ClientToServerWire,
  { kind: typeof ROOM_WIRE_KIND.command }
>;

export type CommitArgs<E extends RoomEvent> = {
  readonly actor: RoomActor;
  readonly commandId: string;
  readonly events: E[];
  readonly effects: readonly RoomEffect[];
  readonly madeAt?: number;
};

export const PONG_FRAME = Object.freeze({
  v: WIRE_VERSION,
  kind: ROOM_WIRE_KIND.pong,
});

export function rejectedFrame(commandId: string, error: RoomError): unknown {
  return { v: WIRE_VERSION, kind: ROOM_WIRE_KIND.rejected, commandId, error };
}

export type RoomTamperLayer =
  | 'wire'
  | 'gateway'
  | 'adapter'
  | 'room-server'
  | 'storage'
  | 'matchmaking';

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
  | 'blocked_actor_match_room';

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
