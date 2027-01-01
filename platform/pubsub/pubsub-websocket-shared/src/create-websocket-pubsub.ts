import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type {
  PubSub,
  PubSubConnection,
  PubSubMux,
  PubSubMuxAuthRevoked,
  PubSubStatus,
} from '@platform/pubsub-shared/interface';
import { encodePayload } from '@platform/pubsub-shared/payload';
import { PubSubClosedError } from '@platform/pubsub-shared/pubsub-closed-error';
import { PubSubPublishError } from '@platform/pubsub-shared/pubsub-publish-error';
import { PubSubTopicNotGrantedError } from '@platform/pubsub-shared/pubsub-topic-not-granted-error';
import type { Topic } from '@platform/pubsub-shared/topic';
import { assertValidTopic } from '@platform/pubsub-shared/topic';
import { type DecodedHubFrame, decodeHub, hubDecode } from './hub-decode.actor';
import { MuxClientController } from './mux-client';
import { OrderedDecoder } from './ordered-decoder';
import { fullJitterDelayMs } from './reconnect-backoff';
import type { OpenSocket, SocketConnection } from './socket';
import { TopicGrants } from './topic-grants';
import { type TopicHandler, TopicHandlers } from './topic-handlers';
import {
  type ClientFrame,
  encodeFrame,
  KEEPALIVE_PING,
  KEEPALIVE_PONG,
  MUX_PROTOCOL_VERSION,
  WS_CLOSE_AUTH_REVOKED,
} from './wire';

const LOOK_ANSWERED_WITHIN_MS = { now: 2_000, patiently: 6_000 } as const;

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

export function createWebSocketPubSub(options: WebSocketPubSubOptions): PubSub {
  return new WebSocketPubSub(options);
}

type Live = {
  readonly decoder: OrderedDecoder<DecodedHubFrame>;
  readonly socket: SocketConnection;
  readonly wantedAtConnect: readonly Topic[];
  readonly unanswered: Topic[];
  readonly positions: Map<Topic, string>;
  readonly looks: Set<(isAnswered: boolean) => void>;
  returnWithinMs: number;
  answersLooks: boolean;
  muxEnabled: boolean;
  revokedNotified: boolean;
  admitted: boolean;
  awaitingPong: boolean;
};

type LinkEvents = {
  readonly open: (live: Live) => void;
  readonly message: (live: Live, raw: string) => void;
  readonly close: (live: Live, code?: number) => void;
  readonly reconnectDue: () => void;
};

class WebSocketPubSub implements PubSub {
  private readonly baseMs: number;
  private readonly maxMs: number;
  private readonly keepaliveMs: number;
  private readonly linkEvents: LinkEvents;
  private live: Live | null = null;
  private currentStatus: PubSubStatus = 'connecting';
  private closed = false;
  private renewCredentials = false;
  private reconnectAttempt = 0;
  private returnWithinMs = 0;
  private reconnectTimer: unknown | null = null;
  private keepaliveTimer: unknown | null = null;
  private readonly handlers: TopicHandlers;
  private readonly grants = new TopicGrants();
  private readonly statusListeners = new Set<(s: PubSubStatus) => void>();
  private readonly connectWaiters = new Set<() => void>();
  private readonly muxController: MuxClientController;
  readonly mux: PubSubMux;

  constructor(private readonly options: WebSocketPubSubOptions) {
    assert.nonEmptyString(
      options.url,
      'WebSocketPubSub: url must be non-empty'
    );
    this.handlers = new TopicHandlers(options.logger);
    this.baseMs = options.reconnect?.baseMs ?? 500;
    this.maxMs = options.reconnect?.maxMs ?? 30_000;
    this.keepaliveMs = options.keepaliveMs ?? 25_000;
    assert.positive(
      this.baseMs,
      'WebSocketPubSub: reconnect baseMs must be positive'
    );
    assert.ok(
      this.maxMs >= this.baseMs,
      'WebSocketPubSub: reconnect maxMs must be at least baseMs'
    );
    assert.positive(
      this.keepaliveMs,
      'WebSocketPubSub: keepaliveMs must be positive'
    );
    this.linkEvents = {
      open: (live) => this.startKeepalive(live),
      message: (live, raw) => this.receive(live, raw),
      close: (live, code) => this.connectionLost(live, code),
      reconnectDue: () => void this.openConnection(),
    };
    this.muxController = new MuxClientController({
      timers: options.timers,
      logger: options.logger,
      isClosed: () => this.closed,
      activeLive: () => this.activeMuxLive()?.socket ?? null,
    });
    this.mux = this.muxController.client;
    void this.openConnection();
  }

  async publish(topic: Topic, data: unknown): Promise<void> {
    this.assertOpen();
    assertValidTopic(topic);
    const payload = encodePayload(data);
    await this.waitUntilConnected();
    if (!this.grants.isGranted(topic))
      throw new PubSubTopicNotGrantedError(topic);
    const live = this.live;
    if (live === null || !live.admitted) {
      throw new PubSubPublishError('PubSub WebSocket is not connected');
    }
    live.socket.send(encodeFrame({ op: 'pub', topic, data: payload }));
  }

  subscribe(topic: Topic, handler: TopicHandler): () => void {
    this.assertOpen();
    assertValidTopic(topic);
    const { isFirst } = this.handlers.add(topic, handler);
    if (isFirst && this.live?.admitted) this.subscribeWanted(topic);
    return () => this.unsubscribeHandler(topic, handler);
  }

  status(): PubSubStatus {
    return this.closed ? 'down' : this.currentStatus;
  }

  connection(): PubSubConnection | null {
    return this.live;
  }

  async look(how: 'now' | 'patiently'): Promise<boolean> {
    if (this.reconnectTimer !== null) {
      if (how === 'now') this.reconnect();
      return false;
    }
    const live = this.live;
    if (live?.answersLooks !== true) return false;
    const { promise, resolve } = Promise.withResolvers<boolean>();
    live.looks.add(resolve);
    this.send({ op: 'look', patiently: how === 'patiently' });
    const timer = this.options.timers.setTimeout(() => {
      if (this.live === live) this.abandon(live);
      if (how === 'now' && this.reconnectTimer !== null) this.reconnect();
      resolve(false);
    }, LOOK_ANSWERED_WITHIN_MS[how]);
    try {
      return await promise;
    } finally {
      this.options.timers.clearTimeout(timer);
    }
  }

  onStatus(cb: (s: PubSubStatus) => void): () => void {
    if (this.closed) return () => undefined;
    this.statusListeners.add(cb);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearTimer('reconnectTimer');
    this.clearTimer('keepaliveTimer');
    this.handlers.clear();
    this.statusListeners.clear();
    this.currentStatus = 'down';
    const live = this.live;
    this.live = null;
    this.muxController.clear();
    if (live !== null) this.endLooks(live, false);
    live?.decoder.stop();
    live?.socket.close();
    this.flushConnectWaiters();
    assert.ok(
      this.closed && this.live === null,
      'WebSocketPubSub: closed client must have no live socket'
    );
  }

  private unsubscribeHandler(topic: Topic, handler: TopicHandler): void {
    if (!this.handlers.remove(topic, handler).isLast) return;
    this.grants.forget(topic);
    this.live?.positions.delete(topic);
    if (this.live?.admitted) {
      this.send({ op: 'unsub', topic });
      this.markReadyIfSettled();
    }
  }

  private async openConnection(): Promise<void> {
    if (this.closed) return;
    this.setStatus('connecting');
    const wantedAtConnect = this.handlers.topics;
    try {
      const query = await this.options.credentials(this.renewCredentials);
      if (this.closed) return;
      const url = new URL(this.options.url);
      for (const [name, value] of Object.entries(query)) {
        url.searchParams.set(name, value);
      }
      this.connect(url.toString(), wantedAtConnect);
    } catch (error) {
      this.options.logger.warn('connect failed', { error: String(error) });
      this.connectionLost(null);
    }
  }

  private connect(url: string, wantedAtConnect: readonly Topic[]): void {
    assert.nonEmptyString(
      url,
      'WebSocketPubSub: connect url must be non-empty'
    );
    let live: Live | null = null;
    const socket = this.options.openSocket(url, {
      onOpen: () => {
        if (live !== null && this.live === live) this.linkEvents.open(live);
      },
      onMessage: (raw) => {
        if (live !== null && this.live === live)
          this.linkEvents.message(live, raw);
      },
      onClose: (code) => {
        if (live !== null && this.live === live)
          this.linkEvents.close(live, code);
      },
    });
    live = {
      decoder: new OrderedDecoder(
        hubDecode,
        decodeHub,
        (frame, epoch) => {
          if (live !== null && this.live === live)
            this.onFrame(live, frame, epoch);
        },
        this.options.timers
      ),
      socket,
      wantedAtConnect,
      unanswered: [],
      positions: new Map(),
      looks: new Set(),
      returnWithinMs: 0,
      answersLooks: false,
      muxEnabled: false,
      revokedNotified: false,
      admitted: false,
      awaitingPong: false,
    };
    this.live = live;
  }

  private receive(live: Live, raw: string): void {
    live.awaitingPong = false;
    if (raw === KEEPALIVE_PONG) return;
    live.decoder.receive(raw, this.handlers.moment);
  }

  private onFrame(live: Live, frame: DecodedHubFrame, epoch: number): void {
    if (frame === null) {
      this.options.logger.warn('malformed hub frame dropped');
      return;
    }

    assert.equals(
      this.live,
      live,
      'WebSocketPubSub: incoming frame must belong to active connection'
    );
    if (frame.op === 'grants') {
      live.answersLooks = frame.answersLooks === true;
      live.muxEnabled = frame.mux === MUX_PROTOCOL_VERSION;
      this.noteCrowd(live, frame.returnWithinMs);
      this.admit(live, frame.topics ?? undefined);
      return;
    }
    if (frame.op === 'suback') {
      live.unanswered.splice(live.unanswered.indexOf(frame.topic), 1);
      this.placeTopic(live, frame.topic, frame.position);
      this.markReadyIfSettled();
      return;
    }
    if (frame.op === 'seen') {
      const seen = Object.entries(frame.positions);
      this.noteCrowd(live, frame.returnWithinMs);
      for (const [topic, position] of seen)
        this.placeTopic(live, topic, position);
      this.endLooks(live, seen.length > 0);
      return;
    }
    if (frame.op === 'refused') {
      this.refused(frame.topic);
      return;
    }
    if (this.dispatchMuxFrame(live, frame)) return;
    this.deliverMessage(live, frame, epoch);
  }

  private dispatchMuxFrame(live: Live, frame: DecodedHubFrame): boolean {
    if (frame === null) return false;
    if (frame.op === 'sync.qr' || frame.op === 'sync.mr') {
      this.muxController.settleSync(frame.id, {
        kind: 'ok',
        status: frame.status,
        results: frame.results,
      });
      return true;
    }
    if (frame.op === 'sync.http') {
      this.muxController.settleSync(frame.id, {
        kind: 'http',
        reason: frame.reason,
      });
      return true;
    }
    if (frame.op === 'obs.full') {
      this.muxController.notifyObsFull();
      return true;
    }
    if (frame.op === 'auth.revoked') {
      this.revokeAndClose(live, { reason: frame.reason, epoch: frame.epoch });
      return true;
    }
    return false;
  }

  private deliverMessage(
    live: Live,
    frame: DecodedHubFrame,
    epoch: number
  ): void {
    if (
      frame?.op === 'msg' &&
      live.admitted &&
      this.grants.isGranted(frame.topic)
    )
      this.handlers.dispatch(frame.topic, frame.data, epoch);
  }

  private admit(live: Live, granted: readonly Topic[] | undefined): void {
    assert.equals(this.live, live, 'WebSocketPubSub: admits its open link');
    live.admitted = true;
    this.renewCredentials = false;
    this.grants.afterAuthorization(granted, live.wantedAtConnect);
    this.subscribeGranted();
  }

  private refused(topic: Topic): void {
    if (this.reconnectTimer === null)
      this.options.logger.warn('subscription refused; reconnecting', { topic });
    this.scheduleReconnect();
  }

  private noteCrowd(live: Live, returnWithinMs = 0): void {
    assert.nonNegative(returnWithinMs, 'WebSocketPubSub: returnWithinMs');
    live.returnWithinMs = returnWithinMs;
    this.returnWithinMs = returnWithinMs;
  }

  private placeTopic(
    live: Live,
    topic: Topic,
    position: string | undefined
  ): void {
    if (position !== undefined && this.handlers.has(topic))
      live.positions.set(topic, position);
    else live.positions.delete(topic);
  }

  private subscribeGranted(): void {
    const wanted = this.handlers.topics;
    const withheld = this.grants.withheld(wanted);
    if (withheld.length > 0) {
      this.options.logger.debug('topics not granted; left out', {
        topics: withheld,
      });
    }
    this.subscribeTopics(this.grants.subscribable(wanted));
    if (this.grants.unasked(wanted).length > 0) this.scheduleReconnect();
  }

  private subscribeWanted(topic: Topic): void {
    const decision = this.grants.decide(topic);
    if (decision === 'subscribe') {
      this.subscribeTopics([topic]);
    } else if (decision === 'reauthorize') {
      this.scheduleReconnect();
    } else {
      this.options.logger.debug('topics not granted; left out', {
        topics: [topic],
      });
    }
  }

  private subscribeTopics(topics: readonly Topic[]): void {
    this.live?.unanswered.push(...topics);
    if (topics.length > 0) this.setStatus('connecting');
    for (const topic of topics) this.send({ op: 'sub', topic });
    this.markReadyIfSettled();
  }

  private get pending(): ReadonlySet<Topic> {
    return new Set(
      this.live?.unanswered.filter((topic) => this.handlers.has(topic))
    );
  }

  private markReadyIfSettled(): void {
    if (
      this.closed ||
      !this.live?.admitted ||
      this.pending.size > 0 ||
      this.reconnectTimer !== null
    )
      return;
    assert.ok(
      this.live.admitted && this.pending.size === 0,
      'WebSocketPubSub: ready state requires admitted connection with empty pending set'
    );
    this.reconnectAttempt = 0;
    this.setStatus('connected');
    this.flushConnectWaiters();
  }

  private send(frame: ClientFrame): void {
    this.live?.socket.send(encodeFrame(frame));
  }

  private startKeepalive(live: Live): void {
    assert.equals(
      this.live,
      live,
      'WebSocketPubSub: keepalive must bind to active connection'
    );
    this.clearTimer('keepaliveTimer');
    this.keepaliveTimer = this.options.timers.setInterval(() => {
      if (this.live !== live) return;
      if (live.awaitingPong) {
        this.abandon(live);
        return;
      }
      live.awaitingPong = true;
      live.socket.send(KEEPALIVE_PING);
    }, this.keepaliveMs);
  }

  private endLooks(live: Live, isAnswered: boolean): void {
    for (const answered of live.looks) answered(isAnswered);
    live.looks.clear();
  }

  private abandon(live: Live): void {
    live.socket.close();
    this.connectionLost(live);
  }

  private connectionLost(live: Live | null, code?: number): void {
    if (this.closed) return;
    live?.decoder.stop();
    if (live !== null) {
      this.endLooks(live, false);
      if (code === WS_CLOSE_AUTH_REVOKED) {
        this.markRevoked(live, { reason: 'session_revoked', epoch: 0 });
      } else {
        this.muxController.failFor(live.socket, {
          kind: 'http',
          reason: 'closed',
        });
      }
    }
    if (live !== null && !live.admitted) this.renewCredentials = true;
    this.clearTimer('keepaliveTimer');
    assert.equals(
      this.keepaliveTimer,
      null,
      'WebSocketPubSub: keepalive timer must be cleared after disconnect'
    );
    this.setStatus('down');
    this.scheduleReconnect(this.returnWithinMs);
  }

  private scheduleReconnect(returnWithinMs = 0): void {
    if (this.closed || this.reconnectTimer !== null) return;
    assert.nonNegativeInteger(
      this.reconnectAttempt,
      'WebSocketPubSub: reconnectAttempt must be a non-negative integer'
    );
    const delay = fullJitterDelayMs(
      this.reconnectAttempt,
      Math.max(this.baseMs, returnWithinMs),
      Math.max(this.maxMs, returnWithinMs),
      this.options.random
    );
    assert.nonNegative(
      delay,
      'WebSocketPubSub: reconnect delay must be non-negative'
    );
    this.reconnectAttempt += 1;
    if (this.currentStatus === 'connected') this.setStatus('connecting');
    this.reconnectTimer = this.options.timers.setTimeout(
      () => this.reconnect(),
      delay
    );
  }

  private reconnect(): void {
    assert.ok(!this.closed, 'WebSocketPubSub: a closed client stays away');
    this.clearTimer('reconnectTimer');
    this.clearTimer('keepaliveTimer');
    const old = this.live;
    this.live = null;
    if (old !== null) {
      this.endLooks(old, false);
      this.muxController.failFor(old.socket, {
        kind: 'http',
        reason: 'closed',
      });
    }
    old?.decoder.stop();
    old?.socket.close();
    this.linkEvents.reconnectDue();
  }

  private clearTimer(name: 'reconnectTimer' | 'keepaliveTimer'): void {
    assert.oneOf(
      name,
      ['reconnectTimer', 'keepaliveTimer'],
      'Unknown socket timer'
    );
    const timer = this[name];
    if (timer === null) return;
    if (name === 'reconnectTimer') this.options.timers.clearTimeout(timer);
    else this.options.timers.clearInterval(timer);
    this[name] = null;
  }

  private setStatus(next: PubSubStatus): void {
    assert.oneOf(
      next,
      ['connecting', 'connected', 'down'] as const,
      'WebSocketPubSub: next status must be a valid PubSubStatus'
    );
    if (this.currentStatus === next) return;
    this.currentStatus = next;
    for (const cb of [...this.statusListeners]) {
      try {
        cb(next);
      } catch (error) {
        this.options.logger.warn('onStatus error contained', {
          error: String(error),
        });
      }
    }
  }

  private waitUntilConnected(): Promise<void> {
    if (this.closed) return Promise.reject(new PubSubClosedError());
    if (this.live?.admitted && this.currentStatus === 'connected')
      return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.connectWaiters.add(() => {
        if (this.closed) reject(new PubSubClosedError());
        else resolve();
      });
    });
  }

  private flushConnectWaiters(): void {
    for (const waiter of [...this.connectWaiters]) waiter();
    this.connectWaiters.clear();
  }

  private assertOpen(): void {
    if (this.closed) throw new PubSubClosedError();
  }

  private activeMuxLive(): Live | null {
    if (this.closed || this.currentStatus !== 'connected') return null;
    const live = this.live;
    if (live === null || !live.admitted || !live.muxEnabled) return null;
    return live;
  }

  private markRevoked(live: Live, event: PubSubMuxAuthRevoked): void {
    assert.nonEmptyString(
      event.reason,
      'WebSocketPubSub: revocation reason must be non-empty'
    );
    if (live.revokedNotified) return;
    live.revokedNotified = true;
    this.renewCredentials = true;
    this.muxController.failFor(live.socket, {
      kind: 'revoked',
      reason: event.reason,
      epoch: event.epoch,
    });
    this.muxController.notifyAuthRevoked(event);
  }

  private revokeAndClose(live: Live, event: PubSubMuxAuthRevoked): void {
    this.markRevoked(live, event);
    if (this.closed || this.live !== live) return;
    live.decoder.stop();
    this.endLooks(live, false);
    this.clearTimer('keepaliveTimer');
    this.setStatus('down');
    live.socket.close();
    this.scheduleReconnect(this.returnWithinMs);
  }
}
