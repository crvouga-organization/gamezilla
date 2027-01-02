import { assert } from '@platform/assert-shared/singleton';
import {
  DIRECT_PLAY_SIGNAL_TYPE,
  type DirectPlayHandoffReason,
  type DirectPlayPhase,
  type DirectPlaySignalPayload,
  narrowDirectPlaySignal,
} from './direct-play-phase';
import type { EffectiveIcePolicy, EffectiveRoomMode } from './room-mode';
import {
  sanitizeIceCandidateForPolicy,
  sanitizeSdpForPolicy,
} from './sdp-privacy';
import { emitTamperRefusal, type RoomTamperSink } from './types';
import {
  type ClientToServerWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
  type WireCommand,
} from './wire';

export function commandsInClientFrame(
  frame: ClientToServerWire | null
): readonly WireCommand[] | null {
  if (frame === null) return null;
  if (frame.kind === ROOM_WIRE_KIND.commands) return frame.commands;
  if (frame.kind === ROOM_WIRE_KIND.command) {
    return [{ id: frame.id, ts: frame.ts, payload: frame.payload }];
  }
  return null;
}

export function serverFallbackMode(
  effective: EffectiveRoomMode
): EffectiveRoomMode {
  assert.defined(effective, 'serverFallbackMode requires effective mode');
  return {
    ...effective,
    transport: 'server',
    iceTransportPolicy: 'none',
    directPlayAllowed: false,
  };
}

function sanitizeSdpSignal(args: {
  readonly kind: 'offer' | 'answer';
  readonly payload: { readonly sdp: string; readonly targetClientId?: string };
  readonly policy: EffectiveIcePolicy;
  readonly allowedTurnHosts: readonly string[] | undefined;
  readonly target: { readonly targetClientId?: string };
  readonly onTamper: RoomTamperSink | undefined;
}): DirectPlaySignalPayload | null {
  const res = sanitizeSdpForPolicy(
    args.payload.sdp,
    args.policy,
    args.allowedTurnHosts
  );
  if (!res.ok) {
    emitTamperRefusal(
      {
        code: 'direct_play_ip_leak_blocked',
        layer: 'direct-play',
        reason: res.reason,
      },
      args.onTamper
    );
    return null;
  }
  const payload = { ...args.payload, sdp: res.value, ...args.target };
  return args.kind === 'offer'
    ? { type: DIRECT_PLAY_SIGNAL_TYPE.offer, payload }
    : { type: DIRECT_PLAY_SIGNAL_TYPE.answer, payload };
}

export function sanitizeDirectSignal(args: {
  readonly signal: DirectPlaySignalPayload;
  readonly policy: EffectiveIcePolicy;
  readonly allowedTurnHosts: readonly string[] | undefined;
  readonly remoteClientId: string | undefined;
  readonly onTamper: RoomTamperSink | undefined;
}): DirectPlaySignalPayload | null {
  const { signal, policy, allowedTurnHosts, remoteClientId, onTamper } = args;
  const target =
    remoteClientId === undefined ? {} : { targetClientId: remoteClientId };
  const narrowed = narrowDirectPlaySignal(signal);
  if (narrowed.kind === 'offer' || narrowed.kind === 'answer') {
    return sanitizeSdpSignal({
      kind: narrowed.kind,
      payload: narrowed.signal.payload,
      policy,
      allowedTurnHosts,
      target,
      onTamper,
    });
  }
  if (narrowed.kind === 'ice') {
    const res = sanitizeIceCandidateForPolicy(
      narrowed.signal.payload.candidate,
      policy,
      allowedTurnHosts
    );
    if (!res.ok) {
      emitTamperRefusal(
        {
          code: 'direct_play_ip_leak_blocked',
          layer: 'direct-play',
          reason: res.reason,
        },
        onTamper
      );
      return null;
    }
    return {
      type: DIRECT_PLAY_SIGNAL_TYPE.ice,
      payload: { ...narrowed.signal.payload, candidate: res.value, ...target },
    };
  }
  return signal;
}

export function handoffSignalPayload(args: {
  readonly toPhase: 'relayed' | 'server';
  readonly reason: DirectPlayHandoffReason;
  readonly tipSeq: number;
  readonly tipHash: string;
}): DirectPlaySignalPayload {
  return {
    type: DIRECT_PLAY_SIGNAL_TYPE.handoff,
    payload: {
      toPhase: args.toPhase,
      reason: args.reason,
      tipSeq: args.tipSeq,
      tipHash: args.tipHash,
    },
  };
}

function handoffWireEnvelope(args: {
  readonly topic: string;
  readonly fromPhase: DirectPlayPhase;
  readonly reason: DirectPlayHandoffReason;
  readonly tipSeq: number;
  readonly tipHash: string;
}) {
  return {
    v: 1 as const,
    kind: 'direct-play/handoff' as const,
    topic: args.topic,
    fromPhase: args.fromPhase,
    toPhase: 'server' as const,
    reason: args.reason,
    tipSeq: args.tipSeq,
    tipHash: args.tipHash,
  };
}

export function directSignalWireFrame(args: {
  readonly id: string;
  readonly ts: number;
  readonly payload: DirectPlaySignalPayload;
}) {
  return {
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.signal,
    id: `signal:${args.id}`,
    ts: args.ts,
    payload: args.payload,
  } as const;
}

export function emitDirectTamper(
  code: 'direct_play_downgrade_blocked' | 'direct_play_tamper',
  reason: string,
  onTamper: RoomTamperSink | undefined
): void {
  emitTamperRefusal({ code, layer: 'direct-play', reason }, onTamper);
}

export function notifyServerHandoff(args: {
  readonly topic: string;
  readonly fromPhase: DirectPlayPhase;
  readonly reason: DirectPlayHandoffReason;
  readonly tipSeq: number;
  readonly tipHash: string;
  readonly peerLink: import('./direct-play-phase').DirectPlayPeerLink | null;
  readonly sendSignal: (payload: DirectPlaySignalPayload) => void;
  readonly teardown: () => void;
}): void {
  if (args.peerLink?.isOpen) {
    args.peerLink.send(
      handoffWireEnvelope({
        topic: args.topic,
        fromPhase: args.fromPhase,
        reason: args.reason,
        tipSeq: args.tipSeq,
        tipHash: args.tipHash,
      })
    );
  }
  args.teardown();
  args.sendSignal(
    handoffSignalPayload({
      toPhase: 'server',
      reason: args.reason,
      tipSeq: args.tipSeq,
      tipHash: args.tipHash,
    })
  );
}

export function buildDirectTransportWrapper(args: {
  readonly serverTransport: import('./transport').ClientTransport;
  readonly sendJson: (payload: unknown) => void;
  readonly subscribe: (handler: (raw: unknown) => void) => () => void;
  readonly destroy: () => void;
}): import('./transport').ClientTransport {
  const { serverTransport } = args;
  return {
    get isConnected() {
      return serverTransport.isConnected;
    },
    connect: () => serverTransport.connect(),
    sendJson: args.sendJson,
    subscribe: args.subscribe,
    onHandlers: (handlers) => serverTransport.onHandlers(handlers),
    destroy: args.destroy,
    ...(serverTransport.probeLiveness === undefined
      ? {}
      : { probeLiveness: () => serverTransport.probeLiveness?.() }),
    ...(serverTransport.sendWaiting === undefined
      ? {}
      : { sendWaiting: () => serverTransport.sendWaiting?.() }),
    ...(serverTransport.reconnect === undefined
      ? {}
      : { reconnect: () => serverTransport.reconnect?.() }),
  };
}

export function createManagedPeerLink(args: {
  readonly factory: import('./direct-play-phase').DirectPlayPeerLinkFactory;
  readonly policy: 'all' | 'relay';
  readonly isActive: (
    link: import('./direct-play-phase').DirectPlayPeerLink | null
  ) => boolean;
  readonly onSignal: (signal: DirectPlaySignalPayload) => void;
  readonly onOpen: () => void;
  readonly onClose: () => void;
  readonly onMessage: (raw: unknown) => void;
  readonly onIceFailure: (reason: 'ice_failed' | 'peer_disconnected') => void;
}): import('./direct-play-phase').DirectPlayPeerLink {
  let link: import('./direct-play-phase').DirectPlayPeerLink | null = null;
  link = args.factory({
    iceTransportPolicy: args.policy,
    callbacks: {
      onSignal: (s) => {
        if (args.isActive(link)) args.onSignal(s);
      },
      onDataChannelOpen: () => {
        if (args.isActive(link)) args.onOpen();
      },
      onDataChannelClose: () => {
        if (args.isActive(link)) args.onClose();
      },
      onMessage: (raw) => {
        if (args.isActive(link)) args.onMessage(raw);
      },
      onIceFailure: (reason) => {
        if (args.isActive(link)) args.onIceFailure(reason);
      },
    },
  });
  return link;
}
