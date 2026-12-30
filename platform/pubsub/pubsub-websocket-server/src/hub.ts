import { crash } from '@platform/assert-shared/crash';
import type { Logger } from '@platform/logger-shared/logger';
import type { Topic } from '@platform/pubsub-shared/topic';
import {
  encodeFrame,
  type HubFrame,
  parseClientFrame,
} from '@platform/pubsub-websocket-shared/wire';
import { type PositionsSource, SharedReading } from './shared-reading';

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
};

type Reply = () => Promise<void>;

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

type StoredConnection = { readonly grants: readonly Topic[] | null };

function isStoredConnection(value: unknown): value is StoredConnection {
  if (typeof value !== 'object' || value === null) return false;
  if (!('grants' in value)) return false;
  const grants = value.grants;
  return (
    grants === null ||
    (Array.isArray(grants) && grants.every((t) => typeof t === 'string'))
  );
}

export class PubSubHub {
  private tail: Promise<unknown> = Promise.resolve();
  private readonly soon: SharedReading | null;
  private readonly later: SharedReading | null;

  constructor(private readonly deps: HubDeps) {
    crash(typeof deps.socket === 'function', 'a hub reaches its connections');
    const { positions } = deps;
    this.soon =
      positions === undefined
        ? null
        : new SharedReading(positions, GATHER_FOR_MS);
    this.later =
      positions === undefined
        ? null
        : new SharedReading(positions, GATHER_PATIENTLY_FOR_MS);
  }

  open(connId: string, grants: readonly Topic[] | null): Promise<void> {
    return this.serially(() => this.admit(connId, grants));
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
    grants: readonly Topic[] | null
  ): Promise<void> {
    const stored: StoredConnection = { grants };
    await this.deps.store.put({ [connectionKey(connId)]: stored });
    this.sendTo(connId, {
      op: 'grants',
      topics: grants,
      ...(this.soon === null ? {} : { answersLooks: true }),
      ...(await this.returning()),
    });
  }

  private async returning(): Promise<{ readonly returnWithinMs?: number }> {
    const connections = await this.deps.store.connections();
    const returnWithinMs = (connections / RETURNS_PER_SECOND) * 1_000;
    return returnWithinMs > RETURNS_ANYWAY_WITHIN_MS ? { returnWithinMs } : {};
  }

  private async handle(connId: string, raw: string): Promise<Reply | null> {
    const frame = parseClientFrame(raw);
    if (frame === null) return null;
    const grants = await this.grantsOf(connId);
    if (grants === undefined) {
      this.deps.socket(connId)?.close(1011, 'unknown connection');
      return null;
    }
    if (frame.op === 'look') return this.look(connId, frame.patiently);
    const granted = grants === null || grants.has(frame.topic);
    if (frame.op === 'unsub') {
      await this.deps.store.delete([
        subscriberKey(frame.topic, connId),
        ownedKey(connId, frame.topic),
      ]);
      return null;
    }
    if (frame.op === 'sub') {
      if (granted) return this.subscribe(connId, frame.topic);
      this.sendTo(connId, { op: 'refused', topic: frame.topic });
      return null;
    }
    if (granted) await this.fanOut(frame.topic, frame.data);
    return null;
  }

  private async subscribe(connId: string, topic: Topic): Promise<Reply> {
    await this.deps.store.put({
      [subscriberKey(topic, connId)]: 1,
      [ownedKey(connId, topic)]: 1,
    });
    const reading = this.soon?.positionsOf([topic]);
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
    const topics = await this.topicsOf(connId);
    await this.deps.store.delete([
      connectionKey(connId),
      ...topics.map((topic) => ownedKey(connId, topic)),
      ...topics.map((topic) => subscriberKey(topic, connId)),
    ]);
  }

  private async fanOutBatch(
    messages: readonly { readonly topic: Topic; readonly data: string }[]
  ): Promise<number> {
    if (messages.length === 0) return 0;
    const keyLists = await Promise.all(
      messages.map((message) =>
        this.deps.store.keys(subscriberPrefix(message.topic))
      )
    );
    let delivered = 0;
    const forgotten = new Set<string>();
    for (const [index, message] of messages.entries()) {
      const keys = keyLists[index] ?? [];
      const raw = encodeFrame({
        op: 'msg',
        topic: message.topic,
        data: message.data,
      });
      const prefixLen = subscriberPrefix(message.topic).length;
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
      }
    }
    return delivered;
  }

  private async fanOut(topic: Topic, data: string): Promise<number> {
    const keys = await this.deps.store.keys(subscriberPrefix(topic));
    const raw = encodeFrame({ op: 'msg', topic, data });
    let delivered = 0;
    for (const key of keys) {
      const connId = key.slice(subscriberPrefix(topic).length);
      const socket = this.deps.socket(connId);
      if (socket === null) {
        await this.forget(connId);
        continue;
      }
      try {
        socket.send(raw);
        delivered += 1;
      } catch (error) {
        this.deps.logger.warn('hub send failed', { error: String(error) });
      }
    }
    return delivered;
  }

  private async grantsOf(
    connId: string
  ): Promise<ReadonlySet<Topic> | null | undefined> {
    const stored = await this.deps.store.get(connectionKey(connId));
    if (!isStoredConnection(stored)) return undefined;
    return stored.grants === null ? null : new Set(stored.grants);
  }

  private sendTo(connId: string, frame: HubFrame): void {
    try {
      this.deps.socket(connId)?.send(encodeFrame(frame));
    } catch (error) {
      this.deps.logger.warn('hub send failed', { error: String(error) });
    }
  }
}
