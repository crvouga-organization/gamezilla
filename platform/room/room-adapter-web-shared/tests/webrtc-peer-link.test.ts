// @io-wall-ok network
import { expect, test } from 'bun:test';
import {
  createWebRtcPeerLinkFactory,
  type WebRtcDataChannelPort,
  type WebRtcPeerConnectionPort,
} from '@platform/room-adapter-web-shared/webrtc-peer-link';
import {
  DIRECT_PLAY_SIGNAL_TYPE,
  type DirectPlaySignalPayload,
} from '@platform/room-shared/direct-play-phase';

function createFakeChannel(sent: string[]): WebRtcDataChannelPort {
  let state = 'open';
  return {
    get readyState() {
      return state;
    },
    onopen: null,
    onclose: null,
    onmessage: null,
    send(data) {
      sent.push(data);
    },
    close() {
      state = 'closed';
    },
  };
}

function createFakePeerConnection(sent: string[]): WebRtcPeerConnectionPort {
  let localDescription: { readonly sdp?: string } | null = null;
  const sdp = 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
  return {
    get localDescription() {
      return localDescription;
    },
    iceConnectionState: 'new',
    onicecandidate: null,
    oniceconnectionstatechange: null,
    ondatachannel: null,
    createDataChannel: () => createFakeChannel(sent),
    createOffer: async () => ({ type: 'offer', sdp }),
    createAnswer: async () => ({ type: 'answer', sdp }),
    setLocalDescription: async (desc) => {
      localDescription = desc;
    },
    setRemoteDescription: async () => undefined,
    addIceCandidate: async () => undefined,
    close: () => undefined,
  };
}

test('createWebRtcPeerLinkFactory fails closed with ice_failed when peer connection is unavailable', async () => {
  const failures: string[] = [];
  const factory = createWebRtcPeerLinkFactory({
    createPeerConnection: () => null,
  });
  const link = factory({
    iceTransportPolicy: 'relay',
    callbacks: {
      onSignal: () => undefined,
      onDataChannelOpen: () => undefined,
      onDataChannelClose: () => undefined,
      onMessage: () => undefined,
      onIceFailure: (reason) => failures.push(reason),
    },
  });
  expect(link.isOpen).toBe(false);
  expect(
    link.send({
      v: 1,
      kind: 'direct-play/handoff',
      topic: 'match:1',
      fromPhase: 'relayed',
      toPhase: 'server',
      reason: 'ice_failed',
      tipSeq: 0,
      tipHash: '0000000000000000',
    })
  ).toBe(false);
  await link.startOffer();
  expect(failures).toEqual(['ice_failed']);
  link.close();
});

test('createWebRtcPeerLinkFactory passes iceTransportPolicy and relays signals cleanly', async () => {
  let seenConfig: RTCConfiguration | undefined;
  const sentPayloads: string[] = [];
  const receivedSignals: DirectPlaySignalPayload[] = [];
  const factory = createWebRtcPeerLinkFactory({
    iceServers: [{ urls: 'turn:turn.example.com:3478' }],
    createPeerConnection: (config) => {
      seenConfig = config;
      return createFakePeerConnection(sentPayloads);
    },
  });
  const link = factory({
    iceTransportPolicy: 'relay',
    callbacks: {
      onSignal: (s) => receivedSignals.push(s),
      onDataChannelOpen: () => undefined,
      onDataChannelClose: () => undefined,
      onMessage: () => undefined,
      onIceFailure: () => undefined,
    },
  });

  expect(seenConfig?.iceTransportPolicy).toBe('relay');
  await link.startOffer();
  expect(receivedSignals).toHaveLength(1);
  expect(receivedSignals[0]?.type).toBe(DIRECT_PLAY_SIGNAL_TYPE.offer);
  expect(link.isOpen).toBe(true);
  expect(
    link.send({
      v: 1,
      kind: 'direct-play/handoff',
      topic: 'match:1',
      fromPhase: 'relayed',
      toPhase: 'server',
      reason: 'peer_requested_handoff',
      tipSeq: 0,
      tipHash: '0000000000000000',
    })
  ).toBe(true);
  expect(sentPayloads).toHaveLength(1);
  link.close();
  expect(link.isOpen).toBe(false);
});
