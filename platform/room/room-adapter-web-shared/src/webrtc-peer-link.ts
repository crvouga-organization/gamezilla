// @io-wall-ok network
import { assert } from '@platform/assert-shared/singleton';
import {
  DIRECT_PLAY_SIGNAL_TYPE,
  type DirectPlayPeerLink,
  type DirectPlayPeerLinkCallbacks,
  type DirectPlayPeerLinkFactory,
  type DirectPlaySignalPayload,
  type DirectPlayWireMessage,
  narrowDirectPlaySignal,
} from '@platform/room-shared/direct-play-phase';
import {
  createDirectPlayTransport,
  type DirectPlayTransportArgs,
} from '@platform/room-shared/peer-transport';
import type { ClientTransport } from '@platform/room-shared/transport';
import {
  WebSocketRoomTransport,
  type WebSocketRoomTransportOptions,
} from './websocket-transport';

export type WebRtcDataChannelPort = {
  readonly readyState: string;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  send(data: string): void;
  close(): void;
};

export type WebRtcPeerConnectionPort = {
  readonly localDescription: { readonly sdp?: string } | null;
  readonly iceConnectionState: string;
  onicecandidate:
    | ((event: {
        readonly candidate: {
          readonly candidate: string;
          readonly sdpMid?: string | null;
          readonly sdpMLineIndex?: number | null;
        } | null;
      }) => void)
    | null;
  oniceconnectionstatechange: (() => void) | null;
  ondatachannel:
    | ((event: { readonly channel: WebRtcDataChannelPort }) => void)
    | null;
  createDataChannel(
    label: string,
    init: { readonly ordered: boolean }
  ): WebRtcDataChannelPort;
  createOffer(): Promise<RTCSessionDescriptionInit>;
  createAnswer(): Promise<RTCSessionDescriptionInit>;
  setLocalDescription(desc: RTCLocalSessionDescriptionInit): Promise<void>;
  setRemoteDescription(desc: {
    readonly type: 'offer' | 'answer';
    readonly sdp: string;
  }): Promise<void>;
  addIceCandidate(candidate: {
    readonly candidate: string;
    readonly sdpMid: string | null;
    readonly sdpMLineIndex: number | null;
  }): Promise<void>;
  close(): void;
};

export type WebRtcPeerLinkOptions = {
  readonly iceServers?: readonly RTCIceServer[];
  readonly createPeerConnection?: (
    config: RTCConfiguration
  ) => WebRtcPeerConnectionPort | null;
};

const DEFAULT_CHANNEL_LABEL = 'room-direct-play';

function wrapDataChannel(channel: RTCDataChannel): WebRtcDataChannelPort {
  const port: WebRtcDataChannelPort = {
    get readyState() {
      return channel.readyState;
    },
    set onopen(handler: (() => void) | null) {
      channel.onopen = handler === null ? null : () => handler();
    },
    set onclose(handler: (() => void) | null) {
      channel.onclose = handler === null ? null : () => handler();
    },
    set onmessage(handler:
      | ((event: { readonly data: unknown }) => void)
      | null) {
      channel.onmessage =
        handler === null ? null : (ev) => handler({ data: ev.data });
    },
    send: (data) => channel.send(data),
    close: () => channel.close(),
  };
  return port;
}

function defaultCreatePeerConnection(
  config: RTCConfiguration
): WebRtcPeerConnectionPort | null {
  if (typeof RTCPeerConnection === 'undefined') return null;
  const pc = new RTCPeerConnection(config);
  const port: WebRtcPeerConnectionPort = {
    get localDescription() {
      return pc.localDescription;
    },
    get iceConnectionState() {
      return pc.iceConnectionState;
    },
    set onicecandidate(handler:
      | ((event: {
          readonly candidate: {
            readonly candidate: string;
            readonly sdpMid?: string | null;
            readonly sdpMLineIndex?: number | null;
          } | null;
        }) => void)
      | null) {
      pc.onicecandidate =
        handler === null ? null : (ev) => handler({ candidate: ev.candidate });
    },
    set oniceconnectionstatechange(handler: (() => void) | null) {
      pc.oniceconnectionstatechange = handler === null ? null : () => handler();
    },
    set ondatachannel(handler:
      | ((event: { readonly channel: WebRtcDataChannelPort }) => void)
      | null) {
      pc.ondatachannel =
        handler === null
          ? null
          : (ev) => handler({ channel: wrapDataChannel(ev.channel) });
    },
    createDataChannel: (label, init) =>
      wrapDataChannel(pc.createDataChannel(label, init)),
    createOffer: () => pc.createOffer(),
    createAnswer: () => pc.createAnswer(),
    setLocalDescription: (desc) => pc.setLocalDescription(desc),
    setRemoteDescription: (desc) => pc.setRemoteDescription(desc),
    addIceCandidate: (candidate) => pc.addIceCandidate(candidate),
    close: () => pc.close(),
  };
  return port;
}

function parseWireText(data: unknown): unknown {
  if (typeof data !== 'string') return null;
  try {
    return JSON.parse(data) as unknown;
  } catch {
    return null;
  }
}

function closeBestEffort(target: { close(): void }): boolean {
  try {
    target.close();
    return true;
  } catch {
    return false;
  }
}

class BrowserWebRtcPeerLink implements DirectPlayPeerLink {
  private readonly pc: WebRtcPeerConnectionPort | null;
  private channel: WebRtcDataChannelPort | null = null;
  private closed = false;

  constructor(
    private readonly callbacks: DirectPlayPeerLinkCallbacks,
    iceTransportPolicy: 'all' | 'relay',
    options: WebRtcPeerLinkOptions
  ) {
    assert.defined(callbacks, 'BrowserWebRtcPeerLink requires callbacks');
    const createPc =
      options.createPeerConnection ?? defaultCreatePeerConnection;
    const pc = createPc({
      iceServers: [...(options.iceServers ?? [])],
      iceTransportPolicy,
    });
    this.pc = pc;
    if (pc === null) return;
    pc.onicecandidate = (event) => {
      if (this.closed || event.candidate === null) return;
      this.callbacks.onSignal({
        type: DIRECT_PLAY_SIGNAL_TYPE.ice,
        payload: {
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid ?? null,
          sdpMLineIndex: event.candidate.sdpMLineIndex ?? null,
        },
      });
    };
    pc.oniceconnectionstatechange = () => {
      if (this.closed) return;
      const state = pc.iceConnectionState;
      if (state === 'failed') this.callbacks.onIceFailure('ice_failed');
      else if (state === 'disconnected' || state === 'closed') {
        this.callbacks.onIceFailure('peer_disconnected');
      }
    };
    pc.ondatachannel = (event) => {
      if (!this.closed) this.attachChannel(event.channel);
    };
  }

  get isOpen(): boolean {
    return (
      !this.closed &&
      this.channel !== null &&
      this.channel.readyState === 'open'
    );
  }

  async startOffer(): Promise<void> {
    if (this.closed || this.pc === null) {
      this.callbacks.onIceFailure('ice_failed');
      return;
    }
    this.attachChannel(
      this.pc.createDataChannel(DEFAULT_CHANNEL_LABEL, { ordered: true })
    );
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    const sdp = this.pc.localDescription?.sdp ?? offer.sdp ?? '';
    if (sdp.length === 0) {
      this.callbacks.onIceFailure('ice_failed');
      return;
    }
    this.callbacks.onSignal({
      type: DIRECT_PLAY_SIGNAL_TYPE.offer,
      payload: { sdp },
    });
  }

  async acceptSignal(signal: DirectPlaySignalPayload): Promise<void> {
    if (this.closed || this.pc === null) return;
    const narrowed = narrowDirectPlaySignal(signal);
    if (narrowed.kind === 'offer') {
      await this.pc.setRemoteDescription({
        type: 'offer',
        sdp: narrowed.signal.payload.sdp,
      });
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      const sdp = this.pc.localDescription?.sdp ?? answer.sdp ?? '';
      if (sdp.length === 0) {
        this.callbacks.onIceFailure('ice_failed');
        return;
      }
      this.callbacks.onSignal({
        type: DIRECT_PLAY_SIGNAL_TYPE.answer,
        payload: { sdp },
      });
      return;
    }
    if (narrowed.kind === 'answer') {
      await this.pc.setRemoteDescription({
        type: 'answer',
        sdp: narrowed.signal.payload.sdp,
      });
      return;
    }
    if (narrowed.kind === 'ice') {
      await this.pc.addIceCandidate({
        candidate: narrowed.signal.payload.candidate,
        sdpMid: narrowed.signal.payload.sdpMid,
        sdpMLineIndex: narrowed.signal.payload.sdpMLineIndex,
      });
    }
  }

  send(message: DirectPlayWireMessage): boolean {
    if (!this.isOpen || this.channel === null) return false;
    try {
      this.channel.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  close(): void {
    assert.defined(
      this.callbacks,
      'BrowserWebRtcPeerLink close requires callbacks'
    );
    if (this.closed) return;
    this.closed = true;
    if (this.channel !== null) {
      this.channel.onopen = null;
      this.channel.onclose = null;
      this.channel.onmessage = null;
      closeBestEffort(this.channel);
      this.channel = null;
    }
    if (this.pc !== null) {
      this.pc.onicecandidate = null;
      this.pc.oniceconnectionstatechange = null;
      this.pc.ondatachannel = null;
      closeBestEffort(this.pc);
    }
  }

  private attachChannel(channel: WebRtcDataChannelPort): void {
    assert.defined(channel, 'attachChannel requires a data channel');
    this.channel = channel;
    channel.onopen = () => {
      if (!this.closed) this.callbacks.onDataChannelOpen();
    };
    channel.onclose = () => {
      if (!this.closed) this.callbacks.onDataChannelClose();
    };
    channel.onmessage = (event) => {
      if (!this.closed) this.callbacks.onMessage(parseWireText(event.data));
    };
  }
}

export function createWebRtcPeerLinkFactory(
  options: WebRtcPeerLinkOptions = {}
): DirectPlayPeerLinkFactory {
  assert.defined(options, 'createWebRtcPeerLinkFactory requires options');
  return ({ iceTransportPolicy, callbacks }) =>
    new BrowserWebRtcPeerLink(callbacks, iceTransportPolicy, options);
}

export function createWebDirectPlayTransport(
  args: Omit<DirectPlayTransportArgs, 'serverTransport' | 'peerLinkFactory'> & {
    readonly websocket: WebSocketRoomTransportOptions;
    readonly webrtc?: WebRtcPeerLinkOptions;
  }
): ClientTransport {
  assert.defined(
    args.websocket,
    'createWebDirectPlayTransport requires websocket options'
  );
  const serverTransport = new WebSocketRoomTransport(args.websocket);
  return createDirectPlayTransport({
    ...args,
    serverTransport,
    peerLinkFactory: createWebRtcPeerLinkFactory(args.webrtc),
  });
}
