import { crash } from '@platform/assert-shared/crash';
import type { Logger } from '@platform/logger-shared/logger';
import type { Topic } from '@platform/pubsub-shared/topic';
import {
  type ClientFrame,
  encodeFrame,
  type HubFrame,
  MUX_PROTOCOL_VERSION,
  type MuxClientFrame,
  parseClientFrame,
} from '@platform/pubsub-websocket-shared/wire';
import {
  type HubMuxHandler,
  type HubMuxIdentity,
  type HubMuxObsOutcome,
  type HubMuxRebindOutcome,
  type HubMuxRevoked,
  type HubMuxSyncOutcome,
  type LoadedConnection,
  type RevocationNotice,
  readLoadedConnection,
  revocationOf,
  type StoredConnection,
  USER_TOPIC_PREFIX,
  WS_CLOSE_AUTH_REVOKED,
} from './hub-listen-only';
import { isMuxFrame, muxByteLimitOf, runMuxHandler } from './mux-dispatch';
import {
  DEFAULT_MAX_CONCURRENT_MUX,
  frameBytesAtMost,
  MAX_CLIENT_FRAME_BYTES,
  MAX_CONCURRENT_MUX_LIMIT,
  MAX_MUX_REBIND_BYTES,
  MAX_MUX_SYNC_BYTES,
  MAX_MUX_TELEMETRY_BYTES,
  MAX_SOCKET_MUX_IN_FLIGHT,
  MuxGate,
} from './mux-gate';
import { MuxRebindBarrier, type RebindWait } from './mux-rebind-barrier';
import { type PositionsSource, SharedReading } from './shared-reading';

export {
  DEFAULT_MAX_CONCURRENT_MUX,
  type HubMuxHandler,
  type HubMuxIdentity,
  type HubMuxObsOutcome,
  type HubMuxRebindOutcome,
  type HubMuxRevoked,
  type HubMuxSyncOutcome,
  MAX_CLIENT_FRAME_BYTES,
  MAX_CONCURRENT_MUX_LIMIT,
  MAX_MUX_REBIND_BYTES,
  MAX_MUX_SYNC_BYTES,
  MAX_MUX_TELEMETRY_BYTES,
  MAX_SOCKET_MUX_IN_FLIGHT,
  WS_CLOSE_AUTH_REVOKED,
};

export type HubStore = {
  get(key: string): Promise<unknown>;
  put(entries: Readonly<Record<string, unknown>>): Promise<void>;
  delete(keys: readonly string[]): Promise<void>;
  keys(prefix: string): Promise<readonly string[]>;
  connections(): Promise<number>;
};

export type HubSocket = {
  send(raw: string): void;
  close(code: number, reason: string): void;
};

export type HubDeps = {
  readonly store: HubStore;
  readonly socket: (connId: string) => HubSocket | null;
  readonly logger: Logger;
  readonly positions?: PositionsSource | undefined;
  readonly now?: (() => number) | undefined;
  readonly mux?: HubMuxHandler | undefined;
  readonly maxConcurrentMux?: number | undefined;
  readonly onMuxForget?: ((connId: string) => void) | undefined;
};

type Reply = () => Promise<void>;

type MuxDispatchArgs = {
  readonly connId: string;
  readonly handler: HubMuxHandler;
  readonly identity: HubMuxIdentity;
  readonly frame: MuxClientFrame;
  readonly wait?: RebindWait | undefined;
};

const GATHER_FOR_MS = 10;
const GATHER_PATIENTLY_FOR_MS = 1_000;
const RETURNS_PER_SECOND = 50;
const RETURNS_ANYWAY_WITHIN_MS = 500;

export const CONNECTION_PREFIX = 'conn|';
const connectionKey = (connId: string) => `${CONNECTION_PREFIX}${connId}`;
const subscriberPrefix = (topic: Topic) => `sub|${topic}|`;
const subscriberKey = (topic: Topic, connId: string) =>
  `${subscriberPrefix(topic)}${connId}`;
const ownedPrefix = (connId: string) => `own|${connId}|`;
const ownedKey = (connId: string, topic: Topic) =>
  `${ownedPrefix(connId)}${topic}`;

export class PubSubHub {
  private tail: Promise<unknown> = Promise.resolve();
  private readonly soon: SharedReading | null;
  private readonly later: SharedReading | null;
  private readonly mux: HubMuxHandler | null;
  private readonly muxGate: MuxGate;
  private readonly rebindBarrier = new MuxRebindBarrier();

  constructor(private readonly deps: HubDeps) {
    crash(typeof deps.socket === 'function', 'a hub reaches its connections');
    const { positions, mux, now } = deps;
    if (mux !== undefined) {
      crash(
        typeof now === 'function',
        'a mux-enabled hub requires an injected clock'
      );
    }
    this.mux = mux ?? null;
    this.muxGate = new MuxGate(now ?? null, deps.maxConcurrentMux);
    this.soon =
      positions === undefined
        ? null
        : new SharedReading(positions, GATHER_FOR_MS);
    this.later =
      positions === undefined
        ? null
        : new SharedReading(positions, GATHER_PATIENTLY_FOR_MS);
  }

  open(
    connId: string,
    grants: readonly Topic[] | null,
    options?: {
      readonly listenOnly?: boolean;
      readonly mux?: boolean;
      readonly identity?: HubMuxIdentity;
    }
  ): Promise<void> {
    return this.serially(() =>
      this.admit(connId, grants, {
        listenOnly: options?.listenOnly === true,
        mux: options?.mux === true && options.identity !== undefined,
        ...(options?.identity === undefined
          ? {}
          : { identity: options.identity }),
      })
    );
  }

  async message(connId: string, raw: string): Promise<void> {
    const reply = await this.serially(() => this.handle(connId, raw));
    await reply?.();
  }

  close(connId: string): Promise<void> {
    return this.serially(() => this.forget(connId));
  }

  publish(topic: Topic, data: string): Promise<number> {
    return this.serially(() => this.fanOut(topic, data));
  }

  publishBatch(
    messages: readonly { readonly topic: Topic; readonly data: string }[]
  ): Promise<number> {
    return this.serially(() => this.fanOutBatch(messages));
  }

  private serially<T>(work: () => Promise<T>): Promise<T> {
    crash(typeof work === 'function', 'hub serialized work must be a function');
    const run = this.tail.then(work, work);
    this.tail = run.catch(() => undefined);
    return run;
  }

  private async admit(
    connId: string,
    grants: readonly Topic[] | null,
    options: {
      readonly listenOnly: boolean;
      readonly mux: boolean;
      readonly identity?: HubMuxIdentity;
    }
  ): Promise<void> {
    const enableMux =
      this.mux !== null &&
      !options.listenOnly &&
      options.mux &&
      options.identity !== undefined;
    const stored: StoredConnection = {
      grants,
      ...(options.listenOnly ? { listenOnly: true } : {}),
      ...(enableMux && options.identity !== undefined
        ? { mux: true, identity: options.identity }
        : {}),
    };
    await this.deps.store.put({ [connectionKey(connId)]: stored });
    this.sendTo(connId, {
      op: 'grants',
      topics: grants,
      ...(this.soon === null || options.listenOnly
        ? {}
        : { answersLooks: true }),
      ...(enableMux ? { mux: MUX_PROTOCOL_VERSION } : {}),
      ...(await this.returning()),
    });
  }

  private async returning(): Promise<{ readonly returnWithinMs?: number }> {
    const connections = await this.deps.store.connections();
    const returnWithinMs = (connections / RETURNS_PER_SECOND) * 1_000;
    return returnWithinMs > RETURNS_ANYWAY_WITHIN_MS ? { returnWithinMs } : {};
  }

  private async handle(connId: string, raw: string): Promise<Reply | null> {
    if (!frameBytesAtMost(raw, MAX_CLIENT_FRAME_BYTES)) {
      this.deps.socket(connId)?.close(1009, 'message too large');
      return null;
    }
    const frame = parseClientFrame(raw);
    if (frame === null) return null;
    const connection = await this.connectionOf(connId);
    if (connection === undefined) {
      this.deps.socket(connId)?.close(1011, 'unknown connection');
      return null;
    }
    return this.routeFrame(connId, connection, frame, raw);
  }

  private async routeFrame(
    connId: string,
    connection: LoadedConnection,
    frame: ClientFrame,
    raw: string
  ): Promise<Reply | null> {
    if (isMuxFrame(frame))
      return this.routeMuxFrame(connId, connection, frame, raw);
    if (connection.listenOnly && (frame.op === 'pub' || frame.op === 'look')) {
      this.deps.socket(connId)?.close(1008, 'listen only');
      return null;
    }
    if (frame.op === 'look') return this.look(connId, frame.patiently);
    return this.routeTopicFrame(connId, connection, frame);
  }

  private async routeTopicFrame(
    connId: string,
    connection: LoadedConnection,
    frame: Extract<ClientFrame, { readonly op: 'sub' | 'unsub' | 'pub' }>
  ): Promise<Reply | null> {
    const granted =
      connection.grants === null || connection.grants.has(frame.topic);
    if (frame.op === 'unsub') {
      await this.deps.store.delete([
        subscriberKey(frame.topic, connId),
        ownedKey(connId, frame.topic),
      ]);
      return null;
    }
    if (frame.op === 'sub') {
      if (granted)
        return this.subscribe(connId, frame.topic, connection.listenOnly);
      this.sendTo(connId, { op: 'refused', topic: frame.topic });
      return null;
    }
    if (granted) await this.fanOut(frame.topic, frame.data);
    return null;
  }

  private sendIfSync(
    connId: string,
    frame: MuxClientFrame,
    reason: 'busy' | 'too_large'
  ): void {
    if (frame.op === 'sync.q' || frame.op === 'sync.m') {
      this.sendTo(connId, { op: 'sync.http', id: frame.id, reason });
    }
  }

  private routeMuxFrame(
    connId: string,
    connection: LoadedConnection,
    frame: MuxClientFrame,
    raw: string
  ): Reply | null {
    if (connection.listenOnly) {
      this.deps.socket(connId)?.close(1008, 'listen only');
      return null;
    }
    if (this.mux === null || !connection.mux || connection.identity === null) {
      this.deps.socket(connId)?.close(1008, 'mux not enabled');
      return null;
    }
    if (!frameBytesAtMost(raw, muxByteLimitOf(frame))) {
      if (frame.op === 'sync.q' || frame.op === 'sync.m')
        this.sendIfSync(connId, frame, 'too_large');
      else this.deps.socket(connId)?.close(1009, 'message too large');
      return null;
    }
    if (!this.muxGate.tryAcquire(connId, frame)) {
      this.sendIfSync(connId, frame, 'busy');
      return null;
    }
    const { mux: handler } = this;
    const identity = connection.identity;
    const wait = this.rebindBarrier.enqueue(connId, frame.op === 'auth.rebind');
    return () => this.dispatchMux({ connId, handler, identity, frame, wait });
  }

  private async dispatchMux(args: MuxDispatchArgs): Promise<void> {
    const { connId, handler, identity, frame, wait } = args;
    let keepOpen = true;
    try {
      if (!(await this.rebindBarrier.waitForPrior(wait))) {
        keepOpen = false;
        return;
      }
      const result = await runMuxHandler(handler, identity, frame, connId);
      if (result.kind === 'revoked') {
        keepOpen = false;
        if (wait !== undefined) wait.chain.closed = true;
        await this.revokeConnection(connId, result.reason, result.epoch);
      } else if (result.kind === 'frame') {
        this.sendTo(connId, result.frame);
      }
    } catch (error) {
      this.deps.logger.warn('hub mux handler failed', {
        op: frame.op,
        error: String(error),
      });
      if (frame.op === 'sync.q' || frame.op === 'sync.m') {
        this.sendTo(connId, { op: 'sync.http', id: frame.id, reason: 'busy' });
      }
    } finally {
      this.rebindBarrier.finish(
        connId,
        wait,
        keepOpen && wait?.chain.closed !== true
      );
      this.muxGate.release(connId);
    }
  }

  private async revokeConnection(
    connId: string,
    reason: string,
    epoch: number
  ): Promise<void> {
    this.sendTo(connId, { op: 'auth.revoked', reason, epoch });
    this.closeRevoked(this.deps.socket(connId));
    await this.serially(() => this.forget(connId));
  }

  private closeRevoked(socket: HubSocket | null): void {
    try {
      socket?.close(WS_CLOSE_AUTH_REVOKED, 'auth revoked');
    } catch (error) {
      this.deps.logger.warn('hub revoke close failed', {
        error: String(error),
      });
    }
  }

  private async subscribe(
    connId: string,
    topic: Topic,
    listenOnly: boolean
  ): Promise<Reply> {
    await this.deps.store.put({
      [subscriberKey(topic, connId)]: 1,
      [ownedKey(connId, topic)]: 1,
    });
    const reading = listenOnly ? undefined : this.soon?.positionsOf([topic]);
    return async () => {
      const position = (await reading)?.[topic];
      this.sendTo(connId, {
        op: 'suback',
        topic,
        ...(position === undefined ? {} : { position }),
      });
    };
  }

  private async look(connId: string, patiently: boolean): Promise<Reply> {
    const topics = await this.topicsOf(connId);
    const returning = await this.returning();
    const reading = (patiently ? this.later : this.soon)?.positionsOf(topics);
    return async () => {
      const positions = (await reading) ?? {};
      this.sendTo(connId, { op: 'seen', positions, ...returning });
    };
  }

  private async topicsOf(connId: string): Promise<readonly Topic[]> {
    const owned = await this.deps.store.keys(ownedPrefix(connId));
    return owned.map((key) => key.slice(ownedPrefix(connId).length));
  }

  private async forget(connId: string): Promise<void> {
    this.rebindBarrier.clear(connId);
    this.muxGate.forget(connId);
    this.deps.onMuxForget?.(connId);
    const topics = await this.topicsOf(connId);
    await this.deps.store.delete([
      connectionKey(connId),
      ...topics.map((topic) => ownedKey(connId, topic)),
      ...topics.map((topic) => subscriberKey(topic, connId)),
    ]);
  }

  private async kickIfRevoked(
    connId: string,
    socket: HubSocket,
    revocation: RevocationNotice | null
  ): Promise<boolean> {
    if (revocation === null) return false;
    const connection = await this.connectionOf(connId);
    if (connection?.mux === true) {
      this.sendTo(connId, {
        op: 'auth.revoked',
        reason: revocation.reason,
        epoch: revocation.epoch,
      });
    }
    this.closeRevoked(socket);
    await this.forget(connId);
    return true;
  }

  private async kickAccountSockets(
    topic: Topic,
    revocation: RevocationNotice,
    alreadyHandled: ReadonlySet<string>
  ): Promise<void> {
    const accountId = topic.slice(USER_TOPIC_PREFIX.length);
    const connKeys = await this.deps.store.keys(CONNECTION_PREFIX);
    for (const key of connKeys) {
      const connId = key.slice(CONNECTION_PREFIX.length);
      if (alreadyHandled.has(connId)) continue;
      const connection = await this.connectionOf(connId);
      if (connection === undefined) continue;
      if (
        connection.identity?.accountId !== accountId &&
        connection.grants?.has(topic) !== true
      ) {
        continue;
      }
      const socket = this.deps.socket(connId);
      if (socket !== null) await this.kickIfRevoked(connId, socket, revocation);
      else await this.forget(connId);
    }
  }

  private async deliverToTopic(
    topic: Topic,
    data: string,
    keys: readonly string[],
    forgotten: Set<string>
  ): Promise<number> {
    const raw = encodeFrame({ op: 'msg', topic, data });
    const revocation = revocationOf(topic, data);
    const prefixLen = subscriberPrefix(topic).length;
    let delivered = 0;
    for (const key of keys) {
      const connId = key.slice(prefixLen);
      if (forgotten.has(connId)) continue;
      const socket = this.deps.socket(connId);
      if (socket === null) {
        forgotten.add(connId);
        await this.forget(connId);
        continue;
      }
      try {
        socket.send(raw);
        delivered += 1;
      } catch (error) {
        this.deps.logger.warn('hub send failed', { error: String(error) });
      }
      if (await this.kickIfRevoked(connId, socket, revocation)) {
        forgotten.add(connId);
      }
    }
    if (revocation !== null) {
      await this.kickAccountSockets(topic, revocation, forgotten);
    }
    return delivered;
  }

  private async fanOutBatch(
    messages: readonly { readonly topic: Topic; readonly data: string }[]
  ): Promise<number> {
    if (messages.length === 0) return 0;
    const keyLists = await Promise.all(
      messages.map((m) => this.deps.store.keys(subscriberPrefix(m.topic)))
    );
    let delivered = 0;
    const forgotten = new Set<string>();
    for (const [index, message] of messages.entries()) {
      delivered += await this.deliverToTopic(
        message.topic,
        message.data,
        keyLists[index] ?? [],
        forgotten
      );
    }
    return delivered;
  }

  private async fanOut(topic: Topic, data: string): Promise<number> {
    const keys = await this.deps.store.keys(subscriberPrefix(topic));
    return this.deliverToTopic(topic, data, keys, new Set<string>());
  }

  private async connectionOf(
    connId: string
  ): Promise<LoadedConnection | undefined> {
    return readLoadedConnection(
      await this.deps.store.get(connectionKey(connId))
    );
  }

  private sendTo(connId: string, frame: HubFrame): void {
    try {
      this.deps.socket(connId)?.send(encodeFrame(frame));
    } catch (error) {
      this.deps.logger.warn('hub send failed', { error: String(error) });
    }
  }
}
