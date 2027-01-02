import { expect, test } from 'bun:test';
import { AddOne, readTally, TakeOne } from '@platform/room-harness/game-room';
import {
  DIRECT_PLAY_SIGNAL_TYPE,
  narrowDirectPlaySignal,
} from '@platform/room-shared/direct-play-phase';
import {
  createDirectPlayMoveEnvelope,
  DIRECT_PLAY_GENESIS_HASH,
} from '@platform/room-shared/peer-ledger';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import {
  createFaultPeerBus,
  makeDirectMode,
  openDirectPlayPair,
  sampleSdp,
} from './direct-play-fault-bus';

test('default OFF and rated rooms never open a peer link and stay 100% server-authoritative', async () => {
  const bus = createFaultPeerBus();
  const env = await openDirectPlayPair({
    topic: 'match:rated-1',
    mode: makeDirectMode({
      stakes: 'rated',
      transport: 'direct',
      directPlayEnabled: true,
    }),
    faultBus: bus,
  });
  try {
    expect(env.server.effectiveMode.transport).toBe('server');
    expect(env.server.directPlayPhase).toBe('server');
    expect(bus.createdPolicies).toEqual([]);

    await env.alice.command(AddOne({})).wait();
    await env.flush();
    expect(env.server.lastSeq).toBe(1);
    expect(readTally(env.alice.confirmed.read())).toBe(1);
    expect(readTally(env.bob.confirmed.read())).toBe(1);

    env.aliceServerTransport.sendJson({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.signal,
      id: 'signal:hostile_offer',
      ts: 10_050,
      payload: {
        type: DIRECT_PLAY_SIGNAL_TYPE.offer,
        payload: { sdp: sampleSdp(true) },
      },
    });
    await env.flush();
    expect(
      env.serverTamper.some((e) => e.code === 'direct_play_signal_refused')
    ).toBe(true);
    expect(env.server.directPlayPhase).toBe('server');
  } finally {
    env.close();
  }
});

test('strangers enforce relay-only ICE policy and block host candidate IP leaks', async () => {
  const bus = createFaultPeerBus({ includeHostCandidateInSdp: true });
  const env = await openDirectPlayPair({
    topic: 'match:stranger-1',
    mode: makeDirectMode({
      participants: { relationship: 'stranger', relayOnlyRequested: false },
      transport: 'direct',
      directPlayEnabled: true,
    }),
    faultBus: bus,
  });
  try {
    expect(env.server.effectiveMode.transport).toBe('relayed');
    expect(env.server.effectiveMode.iceTransportPolicy).toBe('relay');
    expect(bus.createdPolicies.every((p) => p.policy === 'relay')).toBe(true);

    const bobCtrl = bus.controllers.get('bob');
    const offer = bobCtrl?.receivedSignals
      .map(narrowDirectPlaySignal)
      .find((s) => s.kind === 'offer');
    expect(offer).toBeDefined();
    if (offer && offer.kind === 'offer') {
      expect(offer.signal.payload.sdp).not.toContain('typ host');
      expect(offer.signal.payload.sdp).not.toContain('192.168.1.25');
      expect(offer.signal.payload.sdp).not.toContain('a=rtcp:');
      expect(offer.signal.payload.sdp).not.toContain('raddr');
      expect(offer.signal.payload.sdp).toContain('typ relay');
    }

    env.aliceServerTransport.sendJson({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.signal,
      id: 'signal:hostile_host_ice',
      ts: 10_100,
      payload: {
        type: DIRECT_PLAY_SIGNAL_TYPE.ice,
        payload: {
          candidate: 'candidate:1 1 udp 2122260223 192.168.1.99 54321 typ host',
          sdpMid: '0',
          sdpMLineIndex: 0,
        },
      },
    });
    await env.flush();
    expect(
      env.serverTamper.some((e) => e.code === 'direct_play_ip_leak_blocked')
    ).toBe(true);
  } finally {
    env.close();
  }
});

test('unrated friends exchange moves directly with zero signaling leakage to callers', async () => {
  const bus = createFaultPeerBus();
  const env = await openDirectPlayPair({
    topic: 'match:friends-1',
    mode: makeDirectMode(),
    faultBus: bus,
  });
  try {
    const leakedSignals: unknown[] = [];
    env.alice.live.watch((s) => leakedSignals.push(s));
    env.bob.live.watch((s) => leakedSignals.push(s));

    await env.alice.command(AddOne({})).wait();
    await env.bob.command(AddOne({})).wait();
    await env.alice.command(TakeOne({})).wait();
    await env.flush();

    expect(env.server.lastSeq).toBe(0);
    expect(readTally(env.alice.confirmed.read())).toBe(1);
    expect(readTally(env.bob.confirmed.read())).toBe(1);
    expect(leakedSignals).toEqual([]);
  } finally {
    env.close();
  }
});

test('fault injection: ICE failure cascades one-way direct -> relayed -> server and never returns to direct', async () => {
  const bus = createFaultPeerBus({ failDirectIce: true, failRelayIce: true });
  const env = await openDirectPlayPair({
    topic: 'match:ice-fail',
    mode: makeDirectMode(),
    faultBus: bus,
    allowRelayFallback: true,
  });
  try {
    await env.flush();
    expect(env.aliceTransitions.map((t) => `${t.from}->${t.to}`)).toEqual([
      'direct->relayed',
      'relayed->server',
    ]);
    expect(env.server.directPlayPhase).toBe('server');

    await env.alice.command(AddOne({})).wait();
    await env.bob.command(AddOne({})).wait();
    await env.flush();
    expect(env.server.lastSeq).toBe(2);
    expect(readTally(env.alice.confirmed.read())).toBe(2);
    expect(readTally(env.bob.confirmed.read())).toBe(2);

    env.aliceServerTransport.sendJson({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.signal,
      id: 'signal:retry_offer',
      ts: 10_200,
      payload: {
        type: DIRECT_PLAY_SIGNAL_TYPE.offer,
        payload: { sdp: sampleSdp(true) },
      },
    });
    await env.flush();
    expect(
      env.serverTamper.some((e) => e.code === 'direct_play_downgrade_blocked')
    ).toBe(true);
    expect(env.server.directPlayPhase).toBe('server');
  } finally {
    env.close();
  }
});

test('fault injection: ICE timeout triggers one-way fallback to server', async () => {
  const bus = createFaultPeerBus({ dropNextOffer: true });
  const env = await openDirectPlayPair({
    topic: 'match:ice-timeout',
    mode: makeDirectMode(),
    faultBus: bus,
    allowRelayFallback: false,
    iceTimeoutMs: 500,
  });
  try {
    env.clock.advance(500);
    env.fire();
    await env.flush();
    expect(env.aliceTransitions.some((t) => t.to === 'server')).toBe(true);
    expect(env.server.directPlayPhase).toBe('server');

    await env.alice.command(AddOne({})).wait();
    await env.flush();
    expect(env.server.lastSeq).toBe(1);
    expect(readTally(env.bob.confirmed.read())).toBe(1);
  } finally {
    env.close();
  }
});

test('fault injection: P2P reorder and duplicate delivery converge without duplicate commits', async () => {
  const bus = createFaultPeerBus({
    reorderBuffer: true,
    duplicateEveryMessage: true,
  });
  const env = await openDirectPlayPair({
    topic: 'match:reorder-dup',
    mode: makeDirectMode(),
    faultBus: bus,
  });
  try {
    await env.alice.command(AddOne({})).wait();
    await env.alice.command(AddOne({})).wait();
    await env.alice.command(AddOne({})).wait();
    bus.flushHeldReverse();
    await env.flush();

    expect(readTally(env.alice.confirmed.read())).toBe(3);
    expect(readTally(env.bob.confirmed.read())).toBe(3);
    expect(env.bob.history.read().length).toBe(3);
  } finally {
    env.close();
  }
});

test('fault injection: mid-game channel disconnect hands off one-way to RoomServer and replays moves', async () => {
  const bus = createFaultPeerBus();
  const env = await openDirectPlayPair({
    topic: 'match:midgame-drop',
    mode: makeDirectMode(),
    faultBus: bus,
  });
  try {
    await env.alice.command(AddOne({})).wait();
    await env.bob.command(AddOne({})).wait();
    await env.flush();
    expect(env.server.lastSeq).toBe(0);

    bus.controllers.get('alice')?.closeChannel();
    await env.flush();

    expect(env.server.directPlayPhase).toBe('server');
    expect(env.server.lastSeq).toBe(2);
    expect(readTally(env.alice.confirmed.read())).toBe(2);
    expect(readTally(env.bob.confirmed.read())).toBe(2);

    await env.alice.command(AddOne({})).wait();
    await env.flush();
    expect(env.server.lastSeq).toBe(3);
    expect(readTally(env.alice.confirmed.read())).toBe(3);
    expect(readTally(env.bob.confirmed.read())).toBe(3);
  } finally {
    env.close();
  }
});

test('fault injection: hostile peer equivocation triggers one-way handoff to RoomServer with zero split-brain', async () => {
  const bus = createFaultPeerBus();
  const env = await openDirectPlayPair({
    topic: 'match:hostile-equiv',
    mode: makeDirectMode(),
    faultBus: bus,
  });
  try {
    await env.alice.command(AddOne({})).wait();
    await env.flush();
    expect(readTally(env.alice.confirmed.read())).toBe(1);
    expect(readTally(env.bob.confirmed.read())).toBe(1);

    const conflictingFork = createDirectPlayMoveEnvelope({
      topic: 'match:hostile-equiv',
      seq: 1,
      prevHash: DIRECT_PLAY_GENESIS_HASH,
      commandId: 'hostile_fork_1',
      actor: { id: 'bob', clientId: 'c-bob' },
      ts: 10_500,
      payload: TakeOne({}),
    });
    bus.controllers.get('alice')?.injectMessage(conflictingFork);
    await env.flush();

    expect(
      env.clientTamper.some((e) => e.code === 'direct_play_equivocation')
    ).toBe(true);
    expect(env.server.directPlayPhase).toBe('server');
    expect(
      env.aliceTransitions.some(
        (t) => t.to === 'server' && t.reason === 'equivocation_detected'
      )
    ).toBe(true);

    expect(readTally(env.alice.confirmed.read())).toBe(
      readTally(env.bob.confirmed.read())
    );
    expect(env.alice.history.read().map((e) => e.seq)).toEqual(
      env.bob.history.read().map((e) => e.seq)
    );
    expect(env.server.lastSeq).toBe(1);
  } finally {
    env.close();
  }
});
