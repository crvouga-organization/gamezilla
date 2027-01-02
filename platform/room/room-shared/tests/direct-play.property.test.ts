import { expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  DIRECT_PLAY_PHASE_RANK,
  type DirectPlayMoveEnvelope,
  type DirectPlayPhase,
  stepDirectPlayPhase,
} from '@platform/room-shared/direct-play-phase';
import {
  createDirectPlayMoveEnvelope,
  DIRECT_PLAY_GENESIS_HASH,
  DirectPlayLedger,
  MAX_DIRECT_PLAY_REORDER_WINDOW,
} from '@platform/room-shared/peer-ledger';
import {
  DEFAULT_OPTIMIZATION_FLAGS,
  type RoomModeConfig,
  resolveEffectiveRoomMode,
} from '@platform/room-shared/room-mode';
import {
  sanitizeIceCandidateForPolicy,
  sanitizeSdpForPolicy,
} from '@platform/room-shared/sdp-privacy';
import {
  assertRoomModuleName,
  type RoomTamperRefusal,
} from '@platform/room-shared/types';
import fc from 'fast-check';

const MODULE = assertRoomModuleName('chess-match');
const MOVE_TYPE = asKeyword('test-cmd/move');
const TURN_IP = '198.51.100.10';

function casualFriendsMode(transport: 'direct' | 'relayed' = 'direct') {
  const cfg: RoomModeConfig = {
    moduleName: MODULE,
    stakes: 'casual',
    visibility: 'open-info',
    clock: { kind: 'untimed' },
    durability: 'server-grouped',
    transport,
    participants: {
      relationship: 'verified-unblocked-friends',
      relayOnlyRequested: transport === 'relayed',
    },
    optimizations: DEFAULT_OPTIMIZATION_FLAGS,
    directPlayEnabled: true,
  };
  return resolveEffectiveRoomMode(cfg);
}

function buildChain(
  topic: string,
  count: number
): readonly DirectPlayMoveEnvelope[] {
  const out: DirectPlayMoveEnvelope[] = [];
  let prevHash: string = DIRECT_PLAY_GENESIS_HASH;
  for (let seq = 1; seq <= count; seq += 1) {
    const actor =
      seq % 2 === 1
        ? { id: 'alice', clientId: 'c-alice' }
        : { id: 'bob', clientId: 'c-bob' };
    const env = createDirectPlayMoveEnvelope({
      topic,
      seq,
      prevHash,
      commandId: `cmd_${String(seq)}`,
      actor,
      ts: 1_000 + seq,
      payload: { type: MOVE_TYPE, payload: { ply: seq } },
    });
    out.push(env);
    prevHash = env.entryHash;
  }
  return out;
}

function hashesOf(entries: readonly DirectPlayMoveEnvelope[]): string[] {
  return entries.map((e) => e.entryHash);
}

const phaseArb = fc.constantFrom<DirectPlayPhase>(
  'direct',
  'relayed',
  'server',
  'settled'
);

const ipv4Arb = fc
  .tuple(
    fc.integer({ min: 1, max: 223 }),
    fc.integer({ min: 0, max: 255 }),
    fc.integer({ min: 0, max: 255 }),
    fc.integer({ min: 1, max: 254 })
  )
  .map(([a, b, c, d]) => `${a}.${b}.${c}.${d}`);

test('property: phase transitions are strictly one-way and server/settled never return to direct', () => {
  assertProperty(
    'direct-play-phase-monotone',
    fc.property(
      phaseArb,
      fc.array(phaseArb, { minLength: 1, maxLength: 30 }),
      (start, targets) => {
        let current = start;
        let maxRank = DIRECT_PLAY_PHASE_RANK[start];
        for (const target of targets) {
          const next = stepDirectPlayPhase(current, target);
          const nextRank = DIRECT_PLAY_PHASE_RANK[next.phase];
          expect(nextRank).toBeGreaterThanOrEqual(maxRank);
          if (current === 'server') {
            expect(next.phase).not.toBe('direct');
            expect(next.phase).not.toBe('relayed');
          }
          if (current === 'settled') expect(next.phase).toBe('settled');
          current = next.phase;
          maxRank = nextRank;
        }
      }
    ),
    { numRuns: 300 }
  );
});

test('DirectPlayLedger refuses downgrade attempts and emits tamper refusal', () => {
  const refusals: RoomTamperRefusal[] = [];
  const ledger = new DirectPlayLedger({
    topic: 'match:1',
    effectiveMode: casualFriendsMode('direct'),
    onTamper: (e) => refusals.push(e),
  });
  expect(ledger.phase).toBe('direct');
  expect(ledger.transitionTo('server', 'ice_failed')).toBe(true);
  expect(ledger.transitionTo('direct', 'peer_requested_handoff')).toBe(false);
  expect(ledger.transitionTo('relayed', 'peer_requested_handoff')).toBe(false);
  expect(ledger.phase).toBe('server');
  expect(refusals.map((r) => r.code)).toEqual([
    'direct_play_downgrade_blocked',
    'direct_play_downgrade_blocked',
  ]);
});

test('property: relay policy strips host/srflx/prflx, a=rtcp, raddr/rport, and neutralizes o=/c= IPs', () => {
  assertProperty(
    'sdp-relay-privacy',
    fc.property(
      ipv4Arb,
      ipv4Arb,
      fc.integer({ min: 1024, max: 65535 }),
      (lanIp, srflxIp, port) => {
        const rawSdp = [
          'v=0',
          `o=- 12345 2 IN IP4 ${lanIp}`,
          's=-',
          't=0 0',
          `c=IN IP4 ${lanIp}`,
          'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
          `a=rtcp:${port} IN IP4 ${lanIp}`,
          'a=ice-ufrag:abcd',
          'a=ice-pwd:supersecretpassword123456',
          `a=candidate:1 1 udp 2122260223 ${lanIp} ${port} typ host`,
          `a=candidate:2 1 udp 1686052607 ${srflxIp} ${port} typ srflx raddr ${lanIp} rport ${port}`,
          `a=candidate:3 1 udp 41885439 ${TURN_IP} 50000 typ relay raddr ${srflxIp} rport ${port}`,
          'a=end-of-candidates',
        ].join('\r\n');
        const res = sanitizeSdpForPolicy(rawSdp, 'relay', [TURN_IP]);
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        expect(res.value).not.toContain('typ host');
        expect(res.value).not.toContain('typ srflx');
        expect(res.value).not.toContain('a=rtcp:');
        expect(res.value).not.toContain('raddr');
        expect(res.value).not.toContain('rport');
        expect(res.value).toContain('o=- 12345 2 IN IP4 0.0.0.0');
        expect(res.value).toContain('c=IN IP4 0.0.0.0');
        expect(res.value).toContain('typ relay');
        if (lanIp !== TURN_IP) expect(res.value).not.toContain(lanIp);
        if (srflxIp !== TURN_IP) expect(res.value).not.toContain(srflxIp);
      }
    ),
    { numRuns: 100 }
  );
});

test('relay policy blocks non-relay and unapproved TURN host candidates', () => {
  expect(
    sanitizeIceCandidateForPolicy(
      'candidate:1 1 udp 2122260223 192.168.1.42 54321 typ host',
      'relay',
      [TURN_IP]
    ).ok
  ).toBe(false);
  expect(
    sanitizeIceCandidateForPolicy(
      'candidate:3 1 udp 41885439 203.0.113.99 50000 typ relay raddr 10.0.0.5 rport 9000',
      'relay',
      [TURN_IP]
    ).ok
  ).toBe(false);
  const ok = sanitizeIceCandidateForPolicy(
    `candidate:3 1 udp 41885439 ${TURN_IP} 50000 typ relay raddr 10.0.0.5 rport 9000`,
    'relay',
    [TURN_IP]
  );
  expect(ok.ok).toBe(true);
  if (ok.ok) {
    expect(ok.value).not.toContain('raddr');
    expect(ok.value).not.toContain('10.0.0.5');
  }
  expect(
    sanitizeSdpForPolicy(
      'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n',
      'none'
    ).ok
  ).toBe(false);
});

test('property: arbitrary reordering and duplicate delivery never corrupts accepted move order', () => {
  assertProperty(
    'direct-play-reorder-dup',
    fc.property(
      fc.integer({ min: 1, max: MAX_DIRECT_PLAY_REORDER_WINDOW }),
      fc.array(fc.integer({ min: 0, max: 64 }), {
        minLength: 1,
        maxLength: 60,
      }),
      (chainLength, schedule) => {
        const chain = buildChain('match:prop', chainLength);
        const ledger = new DirectPlayLedger({
          topic: 'match:prop',
          effectiveMode: casualFriendsMode('direct'),
        });
        for (const rawIndex of schedule) {
          const env = chain[rawIndex % chainLength];
          if (env !== undefined) {
            expect(ledger.ingest(env).status).not.toBe('handoff_required');
          }
        }
        for (const env of chain) {
          expect(ledger.ingest(env).status).not.toBe('handoff_required');
        }
        expect(ledger.phase).toBe('direct');
        expect(ledger.sequence).toBe(chainLength);
        expect(hashesOf(ledger.snapshotForServerHandoff())).toEqual(
          hashesOf(chain)
        );
      }
    ),
    { numRuns: 150 }
  );
});

test('fault injection: packet loss gap beyond reorder window triggers one-way handoff', () => {
  const chain = buildChain('match:gap', MAX_DIRECT_PLAY_REORDER_WINDOW + 3);
  const refusals: RoomTamperRefusal[] = [];
  const ledger = new DirectPlayLedger({
    topic: 'match:gap',
    effectiveMode: casualFriendsMode('direct'),
    onTamper: (e) => refusals.push(e),
  });
  const first = chain[0];
  const far = chain[MAX_DIRECT_PLAY_REORDER_WINDOW + 2];
  expect(first).toBeDefined();
  expect(far).toBeDefined();
  if (!first || !far) return;
  expect(ledger.ingest(first).status).toBe('accepted');
  expect(ledger.ingest(far)).toEqual({
    status: 'handoff_required',
    reason: 'dispute_desync',
  });
  expect(ledger.phase).toBe('server');
  expect(refusals.length).toBe(1);
});

test('fault injection: hostile equivocation triggers immediate one-way handoff with no split-brain', () => {
  const chain = buildChain('match:equiv', 2);
  const refusals: RoomTamperRefusal[] = [];
  const ledger = new DirectPlayLedger({
    topic: 'match:equiv',
    effectiveMode: casualFriendsMode('direct'),
    onTamper: (e) => refusals.push(e),
  });
  const move1 = chain[0];
  expect(move1).toBeDefined();
  if (!move1) return;
  expect(ledger.ingest(move1).status).toBe('accepted');
  const fork1 = createDirectPlayMoveEnvelope({
    topic: 'match:equiv',
    seq: 1,
    prevHash: DIRECT_PLAY_GENESIS_HASH,
    commandId: 'cmd_fork_1',
    actor: { id: 'bob', clientId: 'c-bob' },
    ts: 1_999,
    payload: { type: MOVE_TYPE, payload: { ply: 999 } },
  });
  expect(ledger.ingest(fork1)).toEqual({
    status: 'handoff_required',
    reason: 'equivocation_detected',
  });
  expect(ledger.phase).toBe('server');
  expect(refusals.some((r) => r.code === 'direct_play_equivocation')).toBe(
    true
  );
  expect(ledger.snapshotForServerHandoff()).toEqual([move1]);
  expect(ledger.ingest(move1).status).toBe('ignored_server_phase');
});

test('fault injection: tampered payload hash and reserved actor trigger one-way handoff', () => {
  const chain = buildChain('match:tamper', 1);
  const valid = chain[0];
  expect(valid).toBeDefined();
  if (!valid) return;
  const refusals: RoomTamperRefusal[] = [];
  const ledger = new DirectPlayLedger({
    topic: 'match:tamper',
    effectiveMode: casualFriendsMode('direct'),
    onTamper: (e) => refusals.push(e),
  });
  expect(
    ledger.ingest({
      ...valid,
      payload: { type: MOVE_TYPE, payload: { ply: 42 } },
    })
  ).toEqual({ status: 'handoff_required', reason: 'tamper_detected' });
  expect(ledger.phase).toBe('server');
  expect(refusals.some((r) => r.code === 'direct_play_tamper')).toBe(true);

  const ledger2 = new DirectPlayLedger({
    topic: 'match:tamper',
    effectiveMode: casualFriendsMode('direct'),
    onTamper: (e) => refusals.push(e),
  });
  expect(ledger2.ingest({ ...valid, actorId: 'scheduler' })).toEqual({
    status: 'handoff_required',
    reason: 'tamper_detected',
  });
  expect(ledger2.phase).toBe('server');
});
