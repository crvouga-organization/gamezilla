import { assert } from '@platform/assert-shared/singleton';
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
import {
  clearRefreshState,
  handleGrantsRetry,
  notifyStatusListeners,
  pruneUngrantedTopics,
  routeDecodedHubFrame,
  runLinkLook,
  startGrantsRefresh,
  startLinkKeepalive,
  teardownLiveLink,
} from './grants-refresh';
import type { DecodedHubFrame } from './hub-decode.actor';
import type { MuxClientController } from './mux-client';
import { fullJitterDelayMs } from './reconnect-backoff';
import {
  createSocketMuxController,
  endLooks,
  type LinkEvents,
  type Live,
  linkTiming,
  openLink,
  receiveLiveFrame,
  type WebSocketPubSubOptions,
} from './socket-link';
import { TopicGrants } from './topic-grants';
import { type TopicHandler, TopicHandlers } from './topic-handlers';
import { type ClientFrame, encodeFrame, WS_CLOSE_AUTH_REVOKED } from './wire';

const LOOK_ANSWERED_WITHIN_MS = { now: 2_000, patiently: 6_000 } as const;
const GRANTS_REFRESH_TIMEOUT_MS = 5_000;

export type {
  WebSocketPubSubCredentials,
  WebSocketPubSubOptions,
} from './socket-link';
export function createWebSocketPubSub(options: WebSocketPubSubOptions): PubSub {
  return new WebSocketPubSub(options);
}

class WebSocketPubSub implements PubSub {
  private readonly baseMs: number;
  private readonly maxMs: number;
  private readonly keepaliveMs: number;
  private readonly linkEvents: LinkEvents;
  private live: Live | null = null;
  private currentStatus: PubSubStatus = 'connecting';
  private closed = false;
  private everAdmitted = false;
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
    const timing = linkTiming(options);
    this.baseMs = timing.baseMs;
    this.maxMs = timing.maxMs;
    this.keepaliveMs = timing.keepaliveMs;
    this.linkEvents = {
      open: (live) => this.startKeepalive(live),
      message: (live, raw) => receiveLiveFrame(live, raw, this.handlers.moment),
      close: (live, code) => this.connectionLost(live, code),
      reconnectDue: () => void this.openConnection(),
    };
    this.muxController = createSocketMuxController(options, () => ({
      live: this.live,
      closed: this.closed,
      everAdmitted: this.everAdmitted,
      status: this.currentStatus,
    }));
    this.mux = this.muxController.client;
    void this.openConnection();
  }

  get liveRequest() {
    return this.muxController.liveRequest;
  }

  async publish(topic: Topic, data: unknown): Promise<void> {
    if (this.closed) throw new PubSubClosedError();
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
    if (this.closed) throw new PubSubClosedError();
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
    return runLinkLook({
      live,
      how,
      timeoutMs: LOOK_ANSWERED_WITHIN_MS[how],
      timers: this.options.timers,
      onTimeout: () => {
        if (this.live === live) this.abandon(live);
        if (how === 'now' && this.reconnectTimer !== null) this.reconnect();
      },
    });
  }

  onStatus(cb: (s: PubSubStatus) => void): () => void {
    if (this.closed) return () => undefined;
    this.statusListeners.add(cb);
    return () => void this.statusListeners.delete(cb);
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
    this.muxController.clear(live?.socket);
    teardownLiveLink(live, this.options.timers);
    this.flushConnectWaiters();
    assert.ok(
      this.closed && this.live === null,
      'WebSocketPubSub: closed client must have no live socket'
    );
  }

  private unsubscribeHandler(topic: Topic, handler: TopicHandler): void {
    if (!this.handlers.remove(topic, handler).isLast) return;
    this.grants.forget(topic);
    this.live?.subscribed.delete(topic);
    this.live?.positions.delete(topic);
    if (this.live?.admitted) {
      this.send({ op: 'unsub', topic });
      this.markReadyIfSettled();
    }
  }

  private async openConnection(): Promise<void> {
    if (this.closed) return;
    assert.nonEmptyString(
      this.options.url,
      'WebSocketPubSub: missing connection URL'
    );
    this.setStatus('connecting');
    const wantedAtConnect = this.handlers.topics;
    try {
      const query = await this.options.credentials(this.renewCredentials);
      if (this.closed) return;
      this.live = openLink(query, wantedAtConnect, this.options, {
        ...this.linkEvents,
        mux: this.muxController,
        current: () => this.live,
        frame: (live, frame, epoch) => this.onFrame(live, frame, epoch),
      });
    } catch (error) {
      this.options.logger.warn('connect failed', { error: String(error) });
      this.connectionLost(null);
    }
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
    routeDecodedHubFrame({
      live,
      frame,
      epoch,
      muxController: this.muxController,
      hasHandler: (topic) => this.handlers.has(topic),
      onGrants: (topics, returnWithinMs) => {
        this.noteCrowd(live, returnWithinMs);
        this.admit(live, topics);
      },
      onGrantsUpdated: (topics, returnWithinMs) =>
        this.onGrantsUpdated(live, topics, returnWithinMs),
      onGrantsRetry: (rebind) =>
        handleGrantsRetry({
          live,
          rebind,
          isActive: () => !this.closed && this.live === live,
          wanted: () => this.handlers.topics,
          credentials: this.options.credentials,
          rebindAuth: (token) => this.mux.rebindAuth(token),
          logger: this.options.logger,
          timers: this.options.timers,
          fallback: () => this.scheduleReconnect(),
        }),
      onSubackSettled: () => this.markReadyIfSettled(),
      onSeenCrowd: (returnWithinMs) => this.noteCrowd(live, returnWithinMs),
      onRefused: (topic) => this.refused(topic),
      onRevoked: (event) => this.revokeAndClose(live, event),
      onMessage: (topic, data, messageEpoch) => {
        if (live.admitted && this.grants.isGranted(topic)) {
          this.handlers.dispatch(topic, data, messageEpoch);
        }
      },
    });
  }

  private admit(live: Live, granted: readonly Topic[] | undefined): void {
    assert.equals(this.live, live, 'WebSocketPubSub: admits its open link');
    live.admitted = true;
    this.everAdmitted = true;
    this.renewCredentials = false;
    this.grants.afterAuthorization(granted, live.wantedAtConnect);
    this.subscribeGranted();
  }

  private refused(topic: Topic): void {
    if (this.live !== null) this.live.refused = true;
    if (this.reconnectTimer === null)
      this.options.logger.warn('subscription refused; reconnecting', { topic });
    this.scheduleReconnect();
  }

  private noteCrowd(live: Live, returnWithinMs = 0): void {
    assert.nonNegative(returnWithinMs, 'WebSocketPubSub: returnWithinMs');
    live.returnWithinMs = returnWithinMs;
    this.returnWithinMs = returnWithinMs;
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
    if (this.grants.unasked(wanted).length > 0) this.reauthorizeTopics();
  }

  private subscribeWanted(topic: Topic): void {
    const decision = this.grants.decide(topic);
    if (decision === 'subscribe') this.subscribeTopics([topic]);
    else if (decision === 'reauthorize') this.reauthorizeTopics();
    else
      this.options.logger.debug('topics not granted; left out', {
        topics: [topic],
      });
  }

  private reauthorizeTopics(): void {
    const live = this.live;
    if (live?.admitted && live.grantsRefresh && this.reconnectTimer === null) {
      startGrantsRefresh({
        live,
        wanted: this.handlers.topics,
        timeoutMs: GRANTS_REFRESH_TIMEOUT_MS,
        timers: this.options.timers,
        onTimeout: () => {
          if (this.live === live) this.scheduleReconnect();
        },
      });
      return;
    }
    this.scheduleReconnect();
  }

  private onGrantsUpdated(
    live: Live,
    granted: readonly Topic[] | undefined,
    returnWithinMs: number | undefined
  ): void {
    if (!live.admitted) return;
    const wantedAtRefresh = live.refreshWanted ?? this.handlers.topics;
    clearRefreshState(live, this.options.timers);
    this.noteCrowd(live, returnWithinMs);
    this.grants.afterAuthorization(granted, wantedAtRefresh);
    pruneUngrantedTopics(live, (topic) => this.grants.isGranted(topic));
    this.subscribeGranted();
  }

  private subscribeTopics(topics: readonly Topic[]): void {
    const live = this.live;
    if (live === null) return;
    const needed = topics.filter((topic) => !live.subscribed.has(topic));
    if (needed.length > 0) {
      for (const topic of needed) live.subscribed.add(topic);
      live.unanswered.push(...needed);
      this.setStatus('connecting');
      for (const topic of needed) this.send({ op: 'sub', topic });
    }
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
    this.keepaliveTimer = startLinkKeepalive({
      live,
      keepaliveMs: this.keepaliveMs,
      timers: this.options.timers,
      isCurrent: () => this.live === live,
      abandon: () => this.abandon(live),
    });
  }

  private abandon(live: Live): void {
    live.socket.close();
    this.connectionLost(live);
  }

  private connectionLost(live: Live | null, code?: number): void {
    if (this.closed) return;
    live?.decoder.stop();
    if (live !== null) {
      clearRefreshState(live, this.options.timers);
      endLooks(live, false);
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
      this.muxController.failFor(old.socket, {
        kind: 'http',
        reason: 'closed',
      });
    }
    teardownLiveLink(old, this.options.timers);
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
    notifyStatusListeners(this.statusListeners, next, this.options.logger);
  }

  private waitUntilConnected(): Promise<void> {
    if (
      !this.closed &&
      this.live?.admitted &&
      this.currentStatus === 'connected'
    )
      return Promise.resolve();
    if (this.closed) return Promise.reject(new PubSubClosedError());
    return new Promise((resolve, reject) => {
      this.connectWaiters.add(() =>
        this.closed ? reject(new PubSubClosedError()) : resolve()
      );
    });
  }

  private flushConnectWaiters(): void {
    for (const waiter of [...this.connectWaiters]) waiter();
    this.connectWaiters.clear();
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
    this.clearTimer('keepaliveTimer');
    this.setStatus('down');
    teardownLiveLink(live, this.options.timers);
    this.scheduleReconnect(this.returnWithinMs);
  }
}
