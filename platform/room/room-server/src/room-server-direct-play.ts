import { assert } from '@platform/assert-shared/singleton';
import {
  DIRECT_PLAY_SIGNAL_TYPE,
  type DirectPlayAnswerSignal,
  type DirectPlayHandoffSignal,
  type DirectPlayIceSignal,
  type DirectPlayOfferSignal,
  type DirectPlayPhase,
  initialDirectPlayPhase,
  isDirectPlaySignalPayload,
  narrowDirectPlaySignal,
  parseDirectPlaySignalPayload,
  stepDirectPlayPhase,
} from '@platform/room-shared/direct-play-phase';
import {
  defaultServerRoomMode,
  type EffectiveIcePolicy,
  type EffectiveRoomMode,
  type RoomModeConfig,
  resolveEffectiveRoomMode,
} from '@platform/room-shared/room-mode';
import {
  emitTamperRefusal,
  type RoomConnection,
  type RoomTamperSink,
} from '@platform/room-shared/room-server-types';
import {
  sanitizeIceCandidateForPolicy,
  sanitizeSdpForPolicy,
} from '@platform/room-shared/sdp-privacy';
import {
  ROOM_ERROR_TYPE,
  type RoomCommand,
  type RoomError,
  type RoomModuleName,
} from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import { hasAuthority, participates } from './room-server-connections';
import { broadcastToConnections } from './room-server-fanout';
import { receiveRoomSignal } from './room-server-signals';
import { sessionGrantValid } from './session-grant';

type RelayArgs = {
  readonly connections: Map<string, RoomConnection>;
  readonly connection: RoomConnection;
  readonly command: RoomCommand;
  readonly now: number;
};

export class RoomServerDirectPlay {
  readonly effectiveMode: EffectiveRoomMode;
  private currentPhase: DirectPlayPhase;
  private readonly allowedTurnHosts: readonly string[] | undefined;
  private readonly onTamper: RoomTamperSink | undefined;

  constructor(args: {
    readonly moduleName: RoomModuleName;
    readonly mode?: RoomModeConfig;
    readonly allowedTurnHosts?: readonly string[];
    readonly onTamper?: RoomTamperSink;
  }) {
    assert.nonEmptyString(
      args.moduleName,
      'RoomServerDirectPlay requires a moduleName'
    );
    this.effectiveMode = resolveEffectiveRoomMode(
      args.mode ?? defaultServerRoomMode(args.moduleName)
    );
    this.currentPhase = initialDirectPlayPhase(this.effectiveMode);
    this.allowedTurnHosts = args.allowedTurnHosts;
    this.onTamper = args.onTamper;
  }

  get phase(): DirectPlayPhase {
    return this.currentPhase;
  }

  private effectiveIcePolicy(): EffectiveIcePolicy {
    if (!this.effectiveMode.directPlayAllowed) return 'none';
    if (this.currentPhase === 'server' || this.currentPhase === 'settled') {
      return 'none';
    }
    return this.currentPhase === 'relayed'
      ? 'relay'
      : this.effectiveMode.iceTransportPolicy;
  }

  markSettled(): void {
    assert.nonEmptyString(
      this.currentPhase,
      'currentPhase must be initialized'
    );
    const stepped = stepDirectPlayPhase(this.currentPhase, 'settled');
    if (stepped.status === 'advanced') this.currentPhase = stepped.phase;
  }

  handleSignal(args: RelayArgs): RoomError | null {
    const parsed = parseDirectPlaySignalPayload(args.command.payload);
    if (parsed === null) {
      return this.refuseMalformedSignal();
    }
    const narrowed = narrowDirectPlaySignal(parsed);
    if (narrowed.kind === 'handoff') {
      return this.handleHandoffSignal(args, narrowed.signal);
    }
    const policy = this.effectiveIcePolicy();
    if (policy === 'none') {
      return this.refuseUnavailableSignal();
    }
    if (narrowed.kind === 'offer' || narrowed.kind === 'answer') {
      return this.handleSdpSignal(args, narrowed.signal, policy);
    }
    return this.handleIceSignal(args, narrowed.signal, policy);
  }

  private refuseMalformedSignal(): RoomError {
    emitTamperRefusal(
      {
        code: 'direct_play_signal_refused',
        layer: 'room-server',
        reason: 'malformed direct-play signal payload',
      },
      this.onTamper
    );
    return {
      type: ROOM_ERROR_TYPE.invalidCommand,
      reason: 'invalid direct-play signal',
    };
  }

  private refuseUnavailableSignal(): RoomError {
    const code = this.effectiveMode.directPlayAllowed
      ? 'direct_play_downgrade_blocked'
      : 'direct_play_signal_refused';
    emitTamperRefusal(
      {
        code,
        layer: 'room-server',
        reason:
          'direct-play signaling refused in server phase or disabled room',
      },
      this.onTamper
    );
    return {
      type: ROOM_ERROR_TYPE.conflict,
      reason: 'direct play unavailable for this room',
    };
  }

  private handleSdpSignal(
    args: RelayArgs,
    parsed: DirectPlayOfferSignal | DirectPlayAnswerSignal,
    policy: 'all' | 'relay'
  ): RoomError | null {
    const sanitized = sanitizeSdpForPolicy(
      parsed.payload.sdp,
      policy,
      this.allowedTurnHosts
    );
    if (!sanitized.ok) {
      emitTamperRefusal(
        {
          code: 'direct_play_ip_leak_blocked',
          layer: 'room-server',
          reason: sanitized.reason,
        },
        this.onTamper
      );
      return {
        type: ROOM_ERROR_TYPE.invalidCommand,
        reason: sanitized.reason,
      };
    }
    const target = parsed.payload.targetClientId;
    this.relayToPeers(
      args,
      {
        type: parsed.type,
        payload: {
          sdp: sanitized.value,
          ...(target === undefined ? {} : { targetClientId: target }),
          from: args.connection.actor,
        },
      },
      target
    );
    return null;
  }

  private handleIceSignal(
    args: RelayArgs,
    parsed: DirectPlayIceSignal,
    policy: 'all' | 'relay'
  ): RoomError | null {
    const sanitized = sanitizeIceCandidateForPolicy(
      parsed.payload.candidate,
      policy,
      this.allowedTurnHosts
    );
    if (!sanitized.ok) {
      emitTamperRefusal(
        {
          code: 'direct_play_ip_leak_blocked',
          layer: 'room-server',
          reason: sanitized.reason,
        },
        this.onTamper
      );
      return {
        type: ROOM_ERROR_TYPE.invalidCommand,
        reason: sanitized.reason,
      };
    }
    const target = parsed.payload.targetClientId;
    this.relayToPeers(
      args,
      {
        type: DIRECT_PLAY_SIGNAL_TYPE.ice,
        payload: {
          candidate: sanitized.value,
          sdpMid: parsed.payload.sdpMid,
          sdpMLineIndex: parsed.payload.sdpMLineIndex,
          ...(target === undefined ? {} : { targetClientId: target }),
          from: args.connection.actor,
        },
      },
      target
    );
    return null;
  }

  private handleHandoffSignal(
    args: RelayArgs,
    parsed: DirectPlayHandoffSignal
  ): RoomError | null {
    assert.defined(parsed.payload, 'handoff signal requires payload');
    const stepped = stepDirectPlayPhase(
      this.currentPhase,
      parsed.payload.toPhase
    );
    if (stepped.status === 'blocked') {
      emitTamperRefusal(
        {
          code: 'direct_play_downgrade_blocked',
          layer: 'room-server',
          reason: `refused handoff downgrade ${this.currentPhase} -> ${parsed.payload.toPhase}`,
        },
        this.onTamper
      );
      return {
        type: ROOM_ERROR_TYPE.conflict,
        reason: 'direct-play handoff is strictly one-way',
      };
    }
    if (stepped.status === 'advanced') {
      this.currentPhase = stepped.phase;
    }
    this.relayToPeers(
      args,
      {
        type: DIRECT_PLAY_SIGNAL_TYPE.handoff,
        payload: {
          toPhase: parsed.payload.toPhase,
          reason: parsed.payload.reason,
          tipSeq: parsed.payload.tipSeq,
          tipHash: parsed.payload.tipHash,
          from: args.connection.actor,
        },
      },
      undefined
    );
    return null;
  }

  private relayToPeers(
    args: RelayArgs,
    payload: unknown,
    targetClientId: string | undefined
  ): void {
    const authority = hasAuthority(args.connections);
    broadcastToConnections(
      args.connections,
      {
        v: WIRE_VERSION,
        kind: ROOM_WIRE_KIND.signal,
        payload,
      },
      (peer) =>
        peer.id !== args.connection.id &&
        participates(peer, authority) &&
        sessionGrantValid(peer.grants, args.now) &&
        (targetClientId === undefined || peer.actor.clientId === targetClientId)
    );
  }
}

export function createRoomServerDirectPlay<
  S extends import('@platform/room-shared/types').RoomState,
  C extends import('@platform/room-shared/types').RoomCommandPayload,
  E extends import('@platform/room-shared/types').RoomEvent,
  Identity,
>(
  config: import('@platform/room-shared/room-server-types').RoomServerConfig<
    S,
    C,
    E,
    Identity
  >,
  signalDeps: {
    readonly connections: Map<string, RoomConnection>;
    readonly authorize: (
      identity: Identity,
      command: RoomCommand,
      grants: readonly string[]
    ) => Promise<RoomError | null>;
    readonly runtimeReceive: (
      command: RoomCommand,
      identity: Identity,
      actor: RoomConnection['actor']
    ) => Promise<RoomError | null> | RoomError | null;
  }
) {
  const directPlay = new RoomServerDirectPlay({
    moduleName: config.module.name,
    ...(config.mode === undefined ? {} : { mode: config.mode }),
    ...(config.allowedTurnHosts === undefined
      ? {}
      : { allowedTurnHosts: config.allowedTurnHosts }),
    ...(config.onTamper === undefined ? {} : { onTamper: config.onTamper }),
  });
  const handleSignal = signalHandlerForRoom<Identity>({
    directPlay,
    connections: signalDeps.connections,
    clock: config.clock,
    authorize: signalDeps.authorize,
    runtimeReceive: signalDeps.runtimeReceive,
    live: config.module.live !== undefined,
    ...(config.onTamper === undefined ? {} : { onTamper: config.onTamper }),
  });
  return { directPlay, handleSignal };
}

export function signalHandlerForRoom<Identity>(deps: {
  readonly directPlay: RoomServerDirectPlay;
  readonly connections: Map<string, RoomConnection>;
  readonly clock: import('@platform/clock-shared/types').Clock;
  readonly authorize: (
    identity: Identity,
    command: RoomCommand,
    grants: readonly string[]
  ) => Promise<RoomError | null>;
  readonly runtimeReceive: (
    command: RoomCommand,
    identity: Identity,
    actor: RoomConnection['actor']
  ) => Promise<RoomError | null> | RoomError | null;
  readonly live: boolean;
  readonly onTamper?: RoomTamperSink;
}) {
  return (
    connection: RoomConnection,
    identity: Identity,
    frame: {
      readonly id: string;
      readonly payload: import('@platform/room-shared/types').RoomCommandPayload;
    }
  ) =>
    routeRoomSignal({
      directPlay: deps.directPlay,
      connections: deps.connections,
      connection,
      command: { id: frame.id, ts: deps.clock.now(), payload: frame.payload },
      identity,
      now: deps.clock.now,
      authorize: (cmd, g) => deps.authorize(identity, cmd, g),
      runtimeReceive: deps.runtimeReceive,
      live: deps.live,
      ...(deps.onTamper === undefined ? {} : { onTamper: deps.onTamper }),
    });
}

export function routeRoomSignal<Identity>(args: {
  readonly directPlay: RoomServerDirectPlay;
  readonly connections: Map<string, RoomConnection>;
  readonly connection: RoomConnection;
  readonly command: RoomCommand;
  readonly identity: Identity;
  readonly now: () => number;
  readonly authorize: (
    command: RoomCommand,
    grants: readonly string[]
  ) => Promise<RoomError | null>;
  readonly runtimeReceive: (
    command: RoomCommand,
    identity: Identity,
    actor: RoomConnection['actor']
  ) => Promise<RoomError | null> | RoomError | null;
  readonly live: boolean;
  readonly onTamper?: RoomTamperSink;
}): Promise<void> {
  assert.defined(args.directPlay, 'routeRoomSignal requires directPlay');
  const isDirect = isDirectPlaySignalPayload(args.command.payload);
  return receiveRoomSignal({
    connections: args.connections,
    connection: args.connection,
    command: args.command,
    identity: args.identity,
    now: args.now,
    authorize: args.authorize,
    handler: isDirect
      ? (cmd) =>
          args.directPlay.handleSignal({
            connections: args.connections,
            connection: args.connection,
            command: cmd,
            now: args.now(),
          })
      : args.runtimeReceive,
    live: isDirect ? false : args.live,
    ...(args.onTamper === undefined ? {} : { onTamper: args.onTamper }),
  });
}
