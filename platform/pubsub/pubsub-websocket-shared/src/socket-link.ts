import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type {
  PubSubMuxAuthRevoked,
  PubSubMuxUnavailableReason,
} from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import { type DecodedHubFrame, decodeHub, hubDecode } from './hub-decode.actor';
import { MuxClientController } from './mux-client';
import { OrderedDecoder } from './ordered-decoder';
import type { OpenSocket, SocketConnection } from './socket';
import { KEEPALIVE_PONG, MUX_PROTOCOL_VERSION } from './wire';

export type WebSocketPubSubCredentials = (
  fresh: boolean
) => Promise<Readonly<Record<string, string>>>;

export type WebSocketPubSubOptions = {
  readonly url: string;
  readonly credentials: WebSocketPubSubCredentials;
  readonly openSocket: OpenSocket;
  readonly timers: Timers;
  readonly random: () => number;
  readonly logger: Logger;
  readonly reconnect?: { readonly baseMs?: number; readonly maxMs?: number };
  readonly keepaliveMs?: number;
};

export type Live = {
  readonly decoder: OrderedDecoder<DecodedHubFrame>;
  readonly socket: SocketConnection;
  readonly wantedAtConnect: readonly Topic[];
  readonly subscribed: Set<Topic>;
  readonly unanswered: Topic[];
  readonly positions: Map<Topic, string>;
  readonly looks: Set<(isAnswered: boolean) => void>;
  returnWithinMs: number;
  answersLooks: boolean;
  muxEnabled: boolean;
  grantsRefresh: boolean;
  refreshWanted: readonly Topic[] | null;
  refreshRetriedRebind: boolean;
  refreshTimer: unknown | null;
  revokedNotified: boolean;
  admitted: boolean;
  refused: boolean;
  awaitingPong: boolean;
};

export type LinkEvents = {
  readonly open: (live: Live) => void;
  readonly message: (live: Live, raw: string) => void;
  readonly close: (live: Live, code?: number) => void;
  readonly reconnectDue: () => void;
};

export function openLink(
  query: Readonly<Record<string, string>>,
  wantedAtConnect: readonly Topic[],
  options: WebSocketPubSubOptions,
  events: LinkEvents & {
    readonly mux?: MuxClientController;
    current: () => Live | null;
    frame: (live: Live, frame: DecodedHubFrame, epoch: number) => void;
  }
): Live {
  const endpoint = new URL(options.url);
  for (const [name, value] of Object.entries(query))
    endpoint.searchParams.set(name, value);
  const url = endpoint.toString();
  assert.nonEmptyString(url, 'WebSocketPubSub: connect url must be non-empty');
  let live: Live | null = null;
  const socket = options.openSocket(url, {
    onOpen: () => {
      if (live === null || events.current() !== live) return;
      events.mux?.opened(live.socket, endpoint.searchParams);
      events.open(live);
    },
    onMessage: (raw) => {
      if (live !== null && events.current() === live) events.message(live, raw);
    },
    onClose: (code) => {
      if (live !== null && events.current() === live) events.close(live, code);
    },
  });
  live = {
    decoder: new OrderedDecoder(
      hubDecode,
      decodeHub,
      (frame, epoch) => {
        if (live === null || events.current() !== live) return;
        if (frame?.op === 'grants') {
          live.answersLooks = frame.answersLooks === true;
          live.muxEnabled = frame.mux === MUX_PROTOCOL_VERSION;
          live.grantsRefresh = live.muxEnabled && frame.grantsRefresh === true;
          events.mux?.grantRequests(live.socket, frame.requestNames, () =>
            options.credentials(false)
          );
        }
        events.frame(live, frame, epoch);
      },
      options.timers
    ),
    socket,
    wantedAtConnect,
    subscribed: new Set(),
    unanswered: [],
    positions: new Map(),
    looks: new Set(),
    returnWithinMs: 0,
    answersLooks: false,
    muxEnabled: false,
    grantsRefresh: false,
    refreshWanted: null,
    refreshRetriedRebind: false,
    refreshTimer: null,
    revokedNotified: false,
    admitted: false,
    refused: false,
    awaitingPong: false,
  };
  return live;
}

export function dispatchMuxFrame(
  controller: MuxClientController,
  frame: DecodedHubFrame,
  revoke: (event: PubSubMuxAuthRevoked) => void
): boolean {
  if (frame === null) return false;
  if (frame.op === 'sync.qr' || frame.op === 'sync.mr') {
    controller.settleSync(
      frame.id,
      { kind: 'ok', status: frame.status, results: frame.results },
      false,
      frame.op
    );
    return true;
  }
  if (frame.op === 'sync.http') {
    controller.settleSync(
      frame.id,
      {
        kind: 'http',
        reason: frame.reason,
      },
      frame.rebind === true,
      frame.op
    );
    return true;
  }
  if (frame.op === 'obs.full') {
    controller.notifyObsFull();
    return true;
  }
  if (frame.op === 'auth.revoked') {
    revoke({ reason: frame.reason, epoch: frame.epoch });
    return true;
  }
  return false;
}

export function receiveLiveFrame(
  live: Live,
  raw: string,
  moment: number
): void {
  live.awaitingPong = false;
  if (raw !== KEEPALIVE_PONG) live.decoder.receive(raw, moment);
}

export function placeTopicPosition(
  live: Live,
  topic: Topic,
  position: string | undefined,
  subscribed: boolean
): void {
  if (position !== undefined && subscribed) live.positions.set(topic, position);
  else live.positions.delete(topic);
}

export function endLooks(live: Live, isAnswered: boolean): void {
  for (const answered of live.looks) answered(isAnswered);
  live.looks.clear();
}

function activeMuxSocket(
  live: Live | null,
  unavailable: boolean
): SocketConnection | null {
  return !unavailable && live?.admitted && live.muxEnabled ? live.socket : null;
}

function muxUnavailableReason(
  live: Live | null,
  flags: {
    readonly everAdmitted: boolean;
    readonly closed: boolean;
    readonly down: boolean;
    readonly refused: boolean;
  }
): PubSubMuxUnavailableReason {
  if (
    flags.closed ||
    flags.down ||
    flags.refused ||
    live === null ||
    !live.admitted
  ) {
    return flags.everAdmitted ? 'reconnecting' : 'cold_start';
  }
  return live.muxEnabled ? 'pending_subscribe' : 'mux_not_granted';
}

export function createSocketMuxController(
  options: Pick<WebSocketPubSubOptions, 'timers' | 'logger'>,
  state: () => {
    readonly live: Live | null;
    readonly closed: boolean;
    readonly everAdmitted: boolean;
    readonly status: 'connecting' | 'connected' | 'down';
  }
): MuxClientController {
  return new MuxClientController({
    timers: options.timers,
    logger: options.logger,
    isClosed: () => state().closed,
    activeLive: () => {
      const s = state();
      return activeMuxSocket(
        s.live,
        s.closed || s.status === 'down' || s.live?.refused === true
      );
    },
    settledLive: () => {
      const s = state();
      return activeMuxSocket(s.live, s.closed || s.status !== 'connected');
    },
    unavailableReason: () => {
      const s = state();
      return muxUnavailableReason(s.live, {
        everAdmitted: s.everAdmitted,
        closed: s.closed,
        down: s.status === 'down',
        refused: s.live?.refused === true,
      });
    },
  });
}

export function linkTiming(options: WebSocketPubSubOptions) {
  const baseMs = options.reconnect?.baseMs ?? 500;
  const maxMs = options.reconnect?.maxMs ?? 30_000;
  const keepaliveMs = options.keepaliveMs ?? 25_000;
  assert.positive(baseMs, 'WebSocketPubSub: reconnect baseMs must be positive');
  assert.ok(
    maxMs >= baseMs,
    'WebSocketPubSub: reconnect maxMs must be at least baseMs'
  );
  assert.positive(keepaliveMs, 'WebSocketPubSub: keepaliveMs must be positive');
  return { baseMs, maxMs, keepaliveMs };
}
