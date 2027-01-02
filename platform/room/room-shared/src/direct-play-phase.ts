import { assert } from '@platform/assert-shared/singleton';
import { asKeyword, type Keyword } from '@platform/keyword-shared/keyword';
import {
  isMessageEnvelope,
  isPlainRecord,
  type Message,
} from '@platform/message-shared/message';
import type { EffectiveRoomMode } from './room-mode';
import type { RoomActor, RoomCommandPayload } from './types';

export type DirectPlayPhase = 'direct' | 'relayed' | 'server' | 'settled';

export const DIRECT_PLAY_PHASE_RANK: Readonly<
  Record<DirectPlayPhase, 0 | 1 | 2 | 3>
> = Object.freeze({
  direct: 0,
  relayed: 1,
  server: 2,
  settled: 3,
});

export type DirectPlayHandoffReason =
  | 'capability_disabled'
  | 'policy_server_only'
  | 'relay_privacy_required'
  | 'ice_failed'
  | 'ice_timeout'
  | 'peer_disconnected'
  | 'channel_closed'
  | 'equivocation_detected'
  | 'tamper_detected'
  | 'dispute_desync'
  | 'peer_requested_handoff'
  | 'settled';

export const MAX_DIRECT_PLAY_SDP_BYTES = 16_384 as const;
export const MAX_DIRECT_PLAY_CANDIDATE_BYTES = 1_024 as const;

export function initialDirectPlayPhase(
  effective: EffectiveRoomMode
): DirectPlayPhase {
  assert.defined(
    effective,
    'initialDirectPlayPhase requires EffectiveRoomMode'
  );
  if (!effective.directPlayAllowed) return 'server';
  if (effective.transport === 'direct') return 'direct';
  if (effective.transport === 'relayed') return 'relayed';
  return 'server';
}

export function stepDirectPlayPhase(
  current: DirectPlayPhase,
  target: DirectPlayPhase
): {
  readonly phase: DirectPlayPhase;
  readonly status: 'advanced' | 'same' | 'blocked';
} {
  const fromRank = DIRECT_PLAY_PHASE_RANK[current];
  const toRank = DIRECT_PLAY_PHASE_RANK[target];
  if (toRank > fromRank) return { phase: target, status: 'advanced' };
  if (toRank === fromRank) return { phase: current, status: 'same' };
  return { phase: current, status: 'blocked' };
}

export const DIRECT_PLAY_SIGNAL_TYPE = {
  offer: asKeyword('room.direct/offer'),
  answer: asKeyword('room.direct/answer'),
  ice: asKeyword('room.direct/ice'),
  handoff: asKeyword('room.direct/handoff'),
} as const;

const DIRECT_PLAY_SIGNAL_TYPES: ReadonlySet<Keyword> = new Set<Keyword>([
  DIRECT_PLAY_SIGNAL_TYPE.offer,
  DIRECT_PLAY_SIGNAL_TYPE.answer,
  DIRECT_PLAY_SIGNAL_TYPE.ice,
  DIRECT_PLAY_SIGNAL_TYPE.handoff,
]);

export type DirectPlayOfferSignal = {
  readonly type: typeof DIRECT_PLAY_SIGNAL_TYPE.offer;
  readonly payload: {
    readonly sdp: string;
    readonly targetClientId?: string;
    readonly from?: RoomActor;
  };
};

export type DirectPlayAnswerSignal = {
  readonly type: typeof DIRECT_PLAY_SIGNAL_TYPE.answer;
  readonly payload: {
    readonly sdp: string;
    readonly targetClientId?: string;
    readonly from?: RoomActor;
  };
};

export type DirectPlayIceSignal = {
  readonly type: typeof DIRECT_PLAY_SIGNAL_TYPE.ice;
  readonly payload: {
    readonly candidate: string;
    readonly sdpMid: string | null;
    readonly sdpMLineIndex: number | null;
    readonly targetClientId?: string;
    readonly from?: RoomActor;
  };
};

export type DirectPlayHandoffSignal = {
  readonly type: typeof DIRECT_PLAY_SIGNAL_TYPE.handoff;
  readonly payload: {
    readonly toPhase: 'relayed' | 'server';
    readonly reason: DirectPlayHandoffReason;
    readonly tipSeq: number;
    readonly tipHash: string;
    readonly from?: RoomActor;
  };
};

export type DirectPlaySignalPayload =
  | DirectPlayOfferSignal
  | DirectPlayAnswerSignal
  | DirectPlayIceSignal
  | DirectPlayHandoffSignal;

export type DirectPlayMoveEnvelope = {
  readonly v: 1;
  readonly kind: 'direct-play/move';
  readonly topic: string;
  readonly seq: number;
  readonly prevHash: string;
  readonly entryHash: string;
  readonly commandId: string;
  readonly actorId: string;
  readonly clientId: string;
  readonly ts: number;
  readonly payload: RoomCommandPayload;
};

export type DirectPlayAckEnvelope = {
  readonly v: 1;
  readonly kind: 'direct-play/ack';
  readonly topic: string;
  readonly seq: number;
  readonly entryHash: string;
  readonly commandId: string;
  readonly actorId: string;
};

export type DirectPlayHandoffEnvelope = {
  readonly v: 1;
  readonly kind: 'direct-play/handoff';
  readonly topic: string;
  readonly fromPhase: DirectPlayPhase;
  readonly toPhase: 'relayed' | 'server';
  readonly reason: DirectPlayHandoffReason;
  readonly tipSeq: number;
  readonly tipHash: string;
};

export type DirectPlayWireMessage =
  | DirectPlayMoveEnvelope
  | DirectPlayAckEnvelope
  | DirectPlayHandoffEnvelope;

export type DirectPlayPhaseTransition = {
  readonly from: DirectPlayPhase;
  readonly to: DirectPlayPhase;
  readonly reason: DirectPlayHandoffReason;
};

export type DirectPlayPeerLinkCallbacks = {
  readonly onSignal: (signal: DirectPlaySignalPayload) => void;
  readonly onDataChannelOpen: () => void;
  readonly onDataChannelClose: () => void;
  readonly onMessage: (raw: unknown) => void;
  readonly onIceFailure: (reason: 'ice_failed' | 'peer_disconnected') => void;
};

export interface DirectPlayPeerLink {
  readonly isOpen: boolean;
  startOffer(): Promise<void>;
  acceptSignal(signal: DirectPlaySignalPayload): Promise<void>;
  send(message: DirectPlayWireMessage): boolean;
  close(): void;
}

export type DirectPlayPeerLinkFactory = (args: {
  readonly iceTransportPolicy: 'all' | 'relay';
  readonly callbacks: DirectPlayPeerLinkCallbacks;
}) => DirectPlayPeerLink;

export function isDirectPlaySignalPayload(
  payload: unknown
): payload is Message {
  return (
    isMessageEnvelope(payload) && DIRECT_PLAY_SIGNAL_TYPES.has(payload.type)
  );
}

const VALID_HANDOFF_REASONS: ReadonlySet<string> = new Set<string>([
  'capability_disabled',
  'policy_server_only',
  'relay_privacy_required',
  'ice_failed',
  'ice_timeout',
  'peer_disconnected',
  'channel_closed',
  'equivocation_detected',
  'tamper_detected',
  'dispute_desync',
  'peer_requested_handoff',
  'settled',
]);

export function isHandoffReason(
  value: unknown
): value is DirectPlayHandoffReason {
  return typeof value === 'string' && VALID_HANDOFF_REASONS.has(value);
}

function parseOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function parseOptionalActor(value: unknown): RoomActor | undefined {
  if (!isPlainRecord(value)) return undefined;
  const id = value['id'];
  const clientId = value['clientId'];
  const valid =
    typeof id === 'string' &&
    id.length > 0 &&
    typeof clientId === 'string' &&
    clientId.length > 0;
  return valid ? { id, clientId } : undefined;
}

type SignalMeta = {
  readonly targetClientId?: string;
  readonly from?: RoomActor;
};

function parseSignalMeta(body: Record<string, unknown>): SignalMeta {
  const from = parseOptionalActor(body['from']);
  const targetClientId = parseOptionalString(body['targetClientId']);
  return {
    ...(targetClientId === undefined ? {} : { targetClientId }),
    ...(from === undefined ? {} : { from }),
  };
}

function parseSdpBody(body: Record<string, unknown>): {
  readonly sdp: string;
  readonly targetClientId?: string;
  readonly from?: RoomActor;
} | null {
  const sdp = body['sdp'];
  if (
    typeof sdp !== 'string' ||
    sdp.length === 0 ||
    sdp.length > MAX_DIRECT_PLAY_SDP_BYTES
  ) {
    return null;
  }
  return { sdp, ...parseSignalMeta(body) };
}

function isValidMLineIndex(value: unknown): value is number | null {
  if (value === null) return true;
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function parseIceSignal(
  body: Record<string, unknown>
): DirectPlayIceSignal | null {
  const candidate = body['candidate'];
  const sdpMid = body['sdpMid'];
  const sdpMLineIndex = body['sdpMLineIndex'];
  if (
    typeof candidate !== 'string' ||
    candidate.length > MAX_DIRECT_PLAY_CANDIDATE_BYTES
  ) {
    return null;
  }
  if (sdpMid !== null && typeof sdpMid !== 'string') return null;
  if (!isValidMLineIndex(sdpMLineIndex)) return null;
  return {
    type: DIRECT_PLAY_SIGNAL_TYPE.ice,
    payload: {
      candidate,
      sdpMid,
      sdpMLineIndex,
      ...parseSignalMeta(body),
    },
  };
}

function parseHandoffSignal(
  body: Record<string, unknown>
): DirectPlayHandoffSignal | null {
  const toPhase = body['toPhase'];
  const reason = body['reason'];
  const tipSeq = body['tipSeq'];
  const tipHash = body['tipHash'];
  if (toPhase !== 'relayed' && toPhase !== 'server') return null;
  if (!isHandoffReason(reason)) return null;
  if (
    typeof tipSeq !== 'number' ||
    !Number.isSafeInteger(tipSeq) ||
    tipSeq < 0
  ) {
    return null;
  }
  if (typeof tipHash !== 'string' || tipHash.length === 0) return null;
  const from = parseOptionalActor(body['from']);
  return {
    type: DIRECT_PLAY_SIGNAL_TYPE.handoff,
    payload: {
      toPhase,
      reason,
      tipSeq,
      tipHash,
      ...(from === undefined ? {} : { from }),
    },
  };
}

export function parseDirectPlaySignalPayload(
  raw: unknown
): DirectPlaySignalPayload | null {
  if (!isDirectPlaySignalPayload(raw) || !isPlainRecord(raw.payload)) {
    return null;
  }
  const body = raw.payload;
  if (raw.type === DIRECT_PLAY_SIGNAL_TYPE.offer) {
    const parsed = parseSdpBody(body);
    return parsed === null
      ? null
      : { type: DIRECT_PLAY_SIGNAL_TYPE.offer, payload: parsed };
  }
  if (raw.type === DIRECT_PLAY_SIGNAL_TYPE.answer) {
    const parsed = parseSdpBody(body);
    return parsed === null
      ? null
      : { type: DIRECT_PLAY_SIGNAL_TYPE.answer, payload: parsed };
  }
  if (raw.type === DIRECT_PLAY_SIGNAL_TYPE.ice) {
    return parseIceSignal(body);
  }
  if (raw.type === DIRECT_PLAY_SIGNAL_TYPE.handoff) {
    return parseHandoffSignal(body);
  }
  return null;
}

export type NarrowedDirectPlaySignal =
  | { readonly kind: 'offer'; readonly signal: DirectPlayOfferSignal }
  | { readonly kind: 'answer'; readonly signal: DirectPlayAnswerSignal }
  | { readonly kind: 'ice'; readonly signal: DirectPlayIceSignal }
  | { readonly kind: 'handoff'; readonly signal: DirectPlayHandoffSignal };

export function narrowDirectPlaySignal(
  signal: DirectPlaySignalPayload
): NarrowedDirectPlaySignal {
  if ('toPhase' in signal.payload) {
    return {
      kind: 'handoff',
      signal: {
        type: DIRECT_PLAY_SIGNAL_TYPE.handoff,
        payload: signal.payload,
      },
    };
  }
  if ('candidate' in signal.payload) {
    return {
      kind: 'ice',
      signal: { type: DIRECT_PLAY_SIGNAL_TYPE.ice, payload: signal.payload },
    };
  }
  if (signal.type === DIRECT_PLAY_SIGNAL_TYPE.offer) {
    return {
      kind: 'offer',
      signal: { type: DIRECT_PLAY_SIGNAL_TYPE.offer, payload: signal.payload },
    };
  }
  return {
    kind: 'answer',
    signal: { type: DIRECT_PLAY_SIGNAL_TYPE.answer, payload: signal.payload },
  };
}
