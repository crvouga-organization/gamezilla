import type { Message } from '@platform/message-shared/message';
import { InMemoryClientStorage } from '@platform/room-adapter-memory-shared/client-storage';
import { LoopbackRoomTransport } from '@platform/room-adapter-memory-shared/loopback-transport';
import { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import { RoomClient } from '@platform/room-client/room-client';
import { gameRoomModule } from '@platform/room-harness/game-room';
import { RoomServer } from '@platform/room-server/room-server';
import {
  DIRECT_PLAY_SIGNAL_TYPE,
  type DirectPlayPeerLink,
  type DirectPlayPeerLinkCallbacks,
  type DirectPlayPeerLinkFactory,
  type DirectPlayPhaseTransition,
  type DirectPlaySignalPayload,
  type DirectPlayWireMessage,
} from '@platform/room-shared/direct-play-phase';
import { createDirectPlayTransport } from '@platform/room-shared/peer-transport';
import {
  DEFAULT_OPTIMIZATION_FLAGS,
  type RoomModeConfig,
} from '@platform/room-shared/room-mode';
import type { RoomState, RoomTamperRefusal } from '@platform/room-shared/types';
import { testPorts } from './ports';

export const TURN_IP = '198.51.100.10';

export function sampleSdp(includeHost: boolean): string {
  const lines = [
    'v=0',
    'o=- 999 2 IN IP4 192.168.1.25',
    's=-',
    't=0 0',
    'c=IN IP4 192.168.1.25',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'a=rtcp:9 IN IP4 192.168.1.25',
    'a=ice-ufrag:ufrag1',
    'a=ice-pwd:password1234567890123456',
    ...(includeHost
      ? ['a=candidate:1 1 udp 2122260223 192.168.1.25 50001 typ host']
      : []),
    `a=candidate:2 1 udp 41885439 ${TURN_IP} 50002 typ relay raddr 192.168.1.25 rport 50001`,
    'a=end-of-candidates',
  ];
  return `${lines.join('\r\n')}\r\n`;
}

export type LinkController = {
  readonly policy: 'all' | 'relay';
  readonly receivedSignals: DirectPlaySignalPayload[];
  readonly sentMessages: DirectPlayWireMessage[];
  readonly callbacks: DirectPlayPeerLinkCallbacks;
  open: boolean;
  closed: boolean;
  failIce: (reason: 'ice_failed' | 'peer_disconnected') => void;
  closeChannel: () => void;
  injectMessage: (raw: unknown) => void;
};

export type FaultNetworkOptions = {
  readonly autoOpen?: boolean;
  readonly dropNextOffer?: boolean;
  readonly failDirectIce?: boolean;
  readonly failRelayIce?: boolean;
  readonly reorderBuffer?: boolean;
  readonly duplicateEveryMessage?: boolean;
  readonly includeHostCandidateInSdp?: boolean;
};

function shouldFailIce(
  options: FaultNetworkOptions,
  policy: 'all' | 'relay'
): boolean {
  return (
    (options.failDirectIce === true && policy === 'all') ||
    (options.failRelayIce === true && policy === 'relay')
  );
}

function makeController(
  policy: 'all' | 'relay',
  callbacks: DirectPlayPeerLinkCallbacks
): LinkController {
  const ctrl: LinkController = {
    policy,
    receivedSignals: [],
    sentMessages: [],
    callbacks,
    open: false,
    closed: false,
    failIce: (reason) => {
      ctrl.open = false;
      callbacks.onIceFailure(reason);
    },
    closeChannel: () => {
      ctrl.open = false;
      callbacks.onDataChannelClose();
    },
    injectMessage: (raw) => {
      if (!ctrl.closed) callbacks.onMessage(raw);
    },
  };
  return ctrl;
}

function acceptPeerSignal(
  ctrl: LinkController,
  options: FaultNetworkOptions,
  signal: DirectPlaySignalPayload
): void {
  if (ctrl.closed) return;
  ctrl.receivedSignals.push(signal);
  if (signal.type === DIRECT_PLAY_SIGNAL_TYPE.offer) {
    if (shouldFailIce(options, ctrl.policy)) {
      ctrl.failIce('ice_failed');
      return;
    }
    ctrl.callbacks.onSignal({
      type: DIRECT_PLAY_SIGNAL_TYPE.answer,
      payload: { sdp: sampleSdp(options.includeHostCandidateInSdp ?? true) },
    });
    if (options.autoOpen !== false) {
      ctrl.open = true;
      ctrl.callbacks.onDataChannelOpen();
    }
    return;
  }
  if (
    signal.type === DIRECT_PLAY_SIGNAL_TYPE.answer &&
    options.autoOpen !== false
  ) {
    ctrl.open = true;
    ctrl.callbacks.onDataChannelOpen();
  }
}

function buildFaultPeerLink(args: {
  readonly peer: string;
  readonly policy: 'all' | 'relay';
  readonly ctrl: LinkController;
  readonly options: FaultNetworkOptions;
  readonly deliver: (
    peer: string,
    ctrl: LinkController,
    message: DirectPlayWireMessage
  ) => boolean;
}): DirectPlayPeerLink {
  const { peer, policy, ctrl, options, deliver } = args;
  return {
    get isOpen() {
      return ctrl.open && !ctrl.closed;
    },
    async startOffer() {
      if (ctrl.closed) return;
      if (shouldFailIce(options, policy)) {
        ctrl.failIce('ice_failed');
        return;
      }
      if (options.dropNextOffer) return;
      ctrl.callbacks.onSignal({
        type: DIRECT_PLAY_SIGNAL_TYPE.offer,
        payload: { sdp: sampleSdp(options.includeHostCandidateInSdp ?? true) },
      });
    },
    async acceptSignal(signal) {
      acceptPeerSignal(ctrl, options, signal);
    },
    send: (message) => deliver(peer, ctrl, message),
    close: () => {
      ctrl.open = false;
      ctrl.closed = true;
    },
  };
}

export function createFaultPeerBus(options: FaultNetworkOptions = {}) {
  const controllers = new Map<string, LinkController>();
  const createdPolicies: Array<{ peer: string; policy: 'all' | 'relay' }> = [];
  const heldMessages: Array<{ target: string; raw: unknown }> = [];

  function deliverMessage(
    peer: string,
    ctrl: LinkController,
    message: DirectPlayWireMessage
  ): boolean {
    if (!ctrl.open || ctrl.closed) return false;
    ctrl.sentMessages.push(message);
    const remote = [...controllers.entries()].find(
      ([name, item]) => name !== peer && !item.closed
    )?.[1];
    if (remote === undefined || !remote.open) return false;
    if (options.reorderBuffer) {
      heldMessages.push({
        target: peer === 'alice' ? 'bob' : 'alice',
        raw: message,
      });
      return true;
    }
    remote.callbacks.onMessage(message);
    if (options.duplicateEveryMessage) remote.callbacks.onMessage(message);
    return true;
  }

  function factoryFor(peer: string): DirectPlayPeerLinkFactory {
    return ({ iceTransportPolicy, callbacks }): DirectPlayPeerLink => {
      createdPolicies.push({ peer, policy: iceTransportPolicy });
      const ctrl = makeController(iceTransportPolicy, callbacks);
      controllers.set(peer, ctrl);
      return buildFaultPeerLink({
        peer,
        policy: iceTransportPolicy,
        ctrl,
        options,
        deliver: deliverMessage,
      });
    };
  }

  function flushHeldReverse(): void {
    for (const item of heldMessages.splice(0).reverse()) {
      const target = controllers.get(item.target);
      if (!target || target.closed) continue;
      target.callbacks.onMessage(item.raw);
      if (options.duplicateEveryMessage) target.callbacks.onMessage(item.raw);
    }
  }

  return { factoryFor, controllers, createdPolicies, flushHeldReverse };
}

export function makeDirectMode(
  overrides: Partial<RoomModeConfig> = {}
): RoomModeConfig {
  return {
    moduleName: gameRoomModule.name,
    stakes: 'casual',
    visibility: 'open-info',
    clock: { kind: 'untimed' },
    durability: 'server-grouped',
    transport: 'direct',
    participants: {
      relationship: 'verified-unblocked-friends',
      relayOnlyRequested: false,
    },
    optimizations: DEFAULT_OPTIMIZATION_FLAGS,
    directPlayEnabled: true,
    ...overrides,
  };
}

async function flushPair(
  a: LoopbackRoomTransport,
  b: LoopbackRoomTransport
): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await a.flush();
    await b.flush();
    await Promise.resolve();
  }
}

export type OpenPairArgs = {
  readonly topic: string;
  readonly mode: RoomModeConfig;
  readonly faultBus?: ReturnType<typeof createFaultPeerBus>;
  readonly allowRelayFallback?: boolean;
  readonly iceTimeoutMs?: number;
};

async function openParticipant(args: {
  readonly server: RoomServer<RoomState, Message, Message, string>;
  readonly topic: string;
  readonly mode: RoomModeConfig;
  readonly who: 'alice' | 'bob';
  readonly ports: ReturnType<typeof testPorts>;
  readonly faultBus: ReturnType<typeof createFaultPeerBus> | undefined;
  readonly allowRelayFallback: boolean | undefined;
  readonly iceTimeoutMs: number | undefined;
  readonly clientTamper: RoomTamperRefusal[];
  readonly transitions: DirectPlayPhaseTransition[];
}) {
  const clientId = `c-${args.who}`;
  const serverTransport = new LoopbackRoomTransport({
    server: args.server,
    connectionId: `conn-${args.who}`,
    identity: args.who,
    clientId,
  });
  const transport = createDirectPlayTransport({
    serverTransport,
    mode: args.mode,
    topic: args.topic,
    actor: { id: args.who, clientId },
    module: gameRoomModule,
    clock: args.ports.clock,
    timers: args.ports.timers,
    createId: args.ports.createId,
    ...(args.faultBus === undefined
      ? {}
      : { peerLinkFactory: args.faultBus.factoryFor(args.who) }),
    ...(args.allowRelayFallback === undefined
      ? {}
      : { allowRelayFallback: args.allowRelayFallback }),
    ...(args.iceTimeoutMs === undefined
      ? {}
      : { iceTimeoutMs: args.iceTimeoutMs }),
    allowedTurnHosts: [TURN_IP],
    onTamper: (e) => args.clientTamper.push(e),
    onPhaseChange: (t) => args.transitions.push(t),
  });
  const client = await RoomClient.open({
    topic: args.topic,
    module: gameRoomModule,
    storage: new InMemoryClientStorage(),
    transport,
    identity: args.who,
    clock: args.ports.clock,
    timers: args.ports.timers,
    createId: args.ports.createId,
  });
  return { client, serverTransport };
}

export async function openDirectPlayPair(args: OpenPairArgs) {
  const ports = testPorts(10_000);
  const serverTamper: RoomTamperRefusal[] = [];
  const clientTamper: RoomTamperRefusal[] = [];
  const aliceTransitions: DirectPlayPhaseTransition[] = [];
  const bobTransitions: DirectPlayPhaseTransition[] = [];
  const server = new RoomServer({
    topic: args.topic,
    module: gameRoomModule,
    storage: new InMemoryRoomStorage(),
    clock: ports.clock,
    timers: ports.timers,
    mode: args.mode,
    allowedTurnHosts: [TURN_IP],
    onTamper: (e) => serverTamper.push(e),
  });
  await server.ready;

  const shared = {
    server,
    topic: args.topic,
    mode: args.mode,
    ports,
    faultBus: args.faultBus,
    allowRelayFallback: args.allowRelayFallback,
    iceTimeoutMs: args.iceTimeoutMs,
    clientTamper,
  };
  const aliceSeat = await openParticipant({
    ...shared,
    who: 'alice',
    transitions: aliceTransitions,
  });
  const bobSeat = await openParticipant({
    ...shared,
    who: 'bob',
    transitions: bobTransitions,
  });
  await aliceSeat.client.whenReady();
  await bobSeat.client.whenReady();
  await flushPair(aliceSeat.serverTransport, bobSeat.serverTransport);
  return {
    clock: ports.clock,
    fire: ports.fire,
    flush: () => flushPair(aliceSeat.serverTransport, bobSeat.serverTransport),
    server,
    alice: aliceSeat.client,
    bob: bobSeat.client,
    aliceServerTransport: aliceSeat.serverTransport,
    bobServerTransport: bobSeat.serverTransport,
    serverTamper,
    clientTamper,
    aliceTransitions,
    bobTransitions,
    close: () => {
      aliceSeat.client.close();
      bobSeat.client.close();
      server.dispose();
    },
  };
}
