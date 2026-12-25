import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type { PubSub, PubSubStatus } from '@platform/pubsub-shared/interface';
import { encodePayload } from '@platform/pubsub-shared/payload';
import { PubSubClosedError } from '@platform/pubsub-shared/pubsub-closed-error';
import { PubSubPublishError } from '@platform/pubsub-shared/pubsub-publish-error';
import type { Topic } from '@platform/pubsub-shared/topic';
import { assertValidTopic } from '@platform/pubsub-shared/topic';
import { type DecodedHubFrame, decodeHub, hubDecode } from './hub-decode.actor';
import { OrderedDecoder } from './ordered-decoder';
import { fullJitterDelayMs } from './reconnect-backoff';
import type { OpenSocket, SocketConnection } from './socket';
import { TopicGrants } from './topic-grants';
import {
  type ClientFrame,
  encodeFrame,
  KEEPALIVE_PING,
  KEEPALIVE_PONG,
} from './wire';

type Handler = (data: unknown) => void;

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
  admitted: boolean;
  awaitingPong: boolean;
};

type LinkEvents = {
  readonly open: (live: Live) => void;
  readonly message: (live: Live, raw: string) => void;
  readonly close: (live: Live) => void;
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
  private reconnectTimer: unknown | null = null;
  private keepaliveTimer: unknown | null = null;
  private subscriptionEpoch = 0;
  private readonly topics = new Map<Topic, Map<Handler, number>>();
  private readonly grants = new TopicGrants();
  private readonly statusListeners = new Set<(s: PubSubStatus) => void>();
  private readonly connectWaiters = new Set<() => void>();

  constructor(private readonly options: WebSocketPubSubOptions) {
    assert.nonEmptyString(
      options.url,
      'WebSocketPubSub: url must be non-empty'
    );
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
      close: (live) => this.connectionLost(live),
      reconnectDue: () => void this.openConnection(),
    };
    void this.openConnection();
  }

  async publish(topic: Topic, data: unknown): Promise<void> {
    this.assertOpen();
    assertValidTopic(topic);
    const payload = encodePayload(data);
    await this.waitUntilConnected();
    if (!this.grants.isGranted(topic)) {
      throw new PubSubPublishError(
        `Publish error: ${topic} is not granted to this connection`
      );
    }
    const live = this.live;
    if (live === null || !live.admitted) {
      throw new PubSubPublishError('PubSub WebSocket is not connected');
    }
    live.socket.send(encodeFrame({ op: 'pub', topic, data: payload }));
  }

  subscribe(topic: Topic, handler: Handler): () => void {
    this.assertOpen();
    assertValidTopic(topic);
    let set = this.topics.get(topic);
    const isFirst = !set;
    if (!set) {
      set = new Map();
      this.topics.set(topic, set);
    }
    if (!set.has(handler)) set.set(handler, ++this.subscriptionEpoch);
    if (isFirst && this.live?.admitted) this.subscribeWanted(topic);
    return () => this.unsubscribeHandler(topic, handler);
  }

  status(): PubSubStatus {
    return this.closed ? 'down' : this.currentStatus;
  }

  connection(): object | null {
    return this.live;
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
    this.topics.clear();
    this.statusListeners.clear();
    this.currentStatus = 'down';
    const live = this.live;
    this.live = null;
    live?.decoder.stop();
    live?.socket.close();
    this.flushConnectWaiters();
    assert.ok(
      this.closed && this.live === null,
      'WebSocketPubSub: closed client must have no live socket'
    );
  }

  private unsubscribeHandler(topic: Topic, handler: Handler): void {
    const set = this.topics.get(topic);
    if (!set) return;
    set.delete(handler);
    if (set.size > 0) return;
    this.topics.delete(topic);
    this.grants.forget(topic);
    if (this.live?.admitted) {
      this.send({ op: 'unsub', topic });
      this.markReadyIfSettled();
    }
  }

  private async openConnection(): Promise<void> {
    if (this.closed) return;
    this.setStatus('connecting');
    const wantedAtConnect = [...this.topics.keys()];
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
      onClose: () => {
        if (live !== null && this.live === live) this.linkEvents.close(live);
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
      admitted: false,
      awaitingPong: false,
    };
    this.live = live;
  }

  private receive(live: Live, raw: string): void {
    live.awaitingPong = false;
    if (raw === KEEPALIVE_PONG) return;
    live.decoder.receive(raw, this.subscriptionEpoch);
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
      live.admitted = true;
      this.renewCredentials = false;
      this.grants.afterAuthorization(
        frame.topics ?? undefined,
        live.wantedAtConnect
      );
      this.subscribeGranted();
      return;
    }
    if (frame.op === 'suback') {
      live.unanswered.splice(live.unanswered.indexOf(frame.topic), 1);
      this.markReadyIfSettled();
      return;
    }
    if (frame.op === 'refused') {
      if (this.reconnectTimer === null) {
        this.options.logger.warn('subscription refused; reconnecting', {
          topic: frame.topic,
        });
      }
      this.scheduleReconnect();
      return;
    }
    if (live.admitted && this.grants.isGranted(frame.topic))
      this.dispatch(frame.topic, frame.data, epoch);
  }

  private subscribeGranted(): void {
    const wanted = [...this.topics.keys()];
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
      this.live?.unanswered.filter((topic) => this.topics.has(topic))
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

  private dispatch(topic: Topic, data: unknown, epoch: number): void {
    const set = this.topics.get(topic);
    if (!set) return;
    if (data === undefined) {
      this.options.logger.warn('malformed payload dropped');
      return;
    }
    // A new subscription cannot receive a frame already in flight at join.
    for (const [handler, joined] of [...set]) {
      if (joined > epoch) continue;
      try {
        handler(data);
      } catch (error) {
        this.options.logger.warn('handler error contained', {
          error: String(error),
        });
      }
    }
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
        live.socket.close();
        this.connectionLost(live);
        return;
      }
      live.awaitingPong = true;
      live.socket.send(KEEPALIVE_PING);
    }, this.keepaliveMs);
  }

  private connectionLost(live: Live | null): void {
    if (this.closed) return;
    live?.decoder.stop();
    if (live !== null && !live.admitted) this.renewCredentials = true;
    this.clearTimer('keepaliveTimer');
    assert.equals(
      this.keepaliveTimer,
      null,
      'WebSocketPubSub: keepalive timer must be cleared after disconnect'
    );
    this.setStatus('down');
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer !== null) return;
    assert.nonNegativeInteger(
      this.reconnectAttempt,
      'WebSocketPubSub: reconnectAttempt must be a non-negative integer'
    );
    const delay = fullJitterDelayMs(
      this.reconnectAttempt,
      this.baseMs,
      this.maxMs,
      this.options.random
    );
    assert.nonNegative(
      delay,
      'WebSocketPubSub: reconnect delay must be non-negative'
    );
    this.reconnectAttempt += 1;
    if (this.currentStatus === 'connected') this.setStatus('connecting');
    this.reconnectTimer = this.options.timers.setTimeout(() => {
      this.reconnectTimer = null;
      const old = this.live;
      this.live = null;
      this.clearTimer('keepaliveTimer');
      old?.decoder.stop();
      old?.socket.close();
      this.linkEvents.reconnectDue();
    }, delay);
  }

  private clearTimer(name: 'reconnectTimer' | 'keepaliveTimer'): void {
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
}
