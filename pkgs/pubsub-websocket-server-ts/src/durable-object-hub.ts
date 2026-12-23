import type { Timers } from '@pkgs/clock-shared-ts/types';
import type { Logger } from '@pkgs/logger-shared-ts/logger';
import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import {
  KEEPALIVE_PING,
  KEEPALIVE_PONG,
} from '@pkgs/pubsub-websocket-shared-ts/wire';
import { type HubSocket, type HubStore, PubSubHub } from './hub';
import {
  decodeHubGrants,
  HUB_GRANTS_HEADER,
  HUB_PUBLISH_BATCH_PATH,
  HUB_PUBLISH_PATH,
  readHubPublish,
  readHubPublishBatch,
} from './hub-http';

type HibernatableSocket = WebSocket & {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
};

type SocketAttachment = {
  readonly connId: string;
  readonly grants: readonly Topic[] | null;
  readonly topics: readonly Topic[];
};

type DurableObjectStorage = {
  get(key: string): Promise<unknown>;
  put(entries: Record<string, unknown>): Promise<void>;
  delete(keys: string[]): Promise<number>;
  list(options: { readonly prefix: string }): Promise<Map<string, unknown>>;
};

export type HubDurableObjectState = {
  readonly storage: DurableObjectStorage;
  acceptWebSocket(ws: WebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): WebSocket[];
  setWebSocketAutoResponse?(pair: unknown): void;
};

type UpgradeResponseInit = ResponseInit & { readonly webSocket: WebSocket };

export type HubDurableObjectConfig = {
  readonly createId: () => string;
  readonly logger: Logger;
  readonly residency?: {
    readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
    readonly idleMs: number;
  };
};

declare const WebSocketPair:
  | (new () => readonly [WebSocket, WebSocket])
  | undefined;
declare const WebSocketRequestResponsePair:
  | (new (
      request: string,
      response: string
    ) => unknown)
  | undefined;

const CONN_PREFIX = 'conn|';
const SUB_PREFIX = 'sub|';
const OWN_PREFIX = 'own|';

function webSocketPairCtor() {
  return typeof WebSocketPair === 'undefined' ? undefined : WebSocketPair;
}

function autoResponsePairCtor() {
  return typeof WebSocketRequestResponsePair === 'undefined'
    ? undefined
    : WebSocketRequestResponsePair;
}

function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string')
  );
}

function parseSocketAttachment(value: unknown): SocketAttachment | null {
  if (typeof value !== 'object' || value === null) return null;
  const connId: unknown = 'connId' in value ? value.connId : undefined;
  if (typeof connId !== 'string') return null;
  const grantsRaw: unknown = 'grants' in value ? value.grants : undefined;
  if (grantsRaw !== null && !isStringArray(grantsRaw)) return null;
  const topicsRaw: unknown = 'topics' in value ? value.topics : [];
  const topics = isStringArray(topicsRaw) ? topicsRaw : [];
  return { connId, grants: grantsRaw, topics };
}

function readStoredGrants(value: unknown): readonly Topic[] | null | undefined {
  if (typeof value !== 'object' || value === null || !('grants' in value)) {
    return undefined;
  }
  const grants: unknown = value.grants;
  if (grants === null || isStringArray(grants)) return grants;
  return undefined;
}

function parseOwnedKey(key: string): { connId: string; topic: Topic } | null {
  if (!key.startsWith(OWN_PREFIX)) return null;
  const rest = key.slice(OWN_PREFIX.length);
  const sep = rest.indexOf('|');
  if (sep <= 0) return null;
  return { connId: rest.slice(0, sep), topic: rest.slice(sep + 1) };
}

function parseSubscriberKey(
  key: string
): { topic: Topic; connId: string } | null {
  if (!key.startsWith(SUB_PREFIX)) return null;
  const rest = key.slice(SUB_PREFIX.length);
  const sep = rest.lastIndexOf('|');
  if (sep < 0 || sep === rest.length - 1) return null;
  return { topic: rest.slice(0, sep), connId: rest.slice(sep + 1) };
}

function addTopicLink(
  connsByTopic: Map<string, Set<string>>,
  topicsByConn: Map<string, Set<string>>,
  connId: string,
  topic: Topic
): void {
  let connTopics = topicsByConn.get(connId);
  if (connTopics === undefined) {
    connTopics = new Set();
    topicsByConn.set(connId, connTopics);
  }
  connTopics.add(topic);
  let topicConns = connsByTopic.get(topic);
  if (topicConns === undefined) {
    topicConns = new Set();
    connsByTopic.set(topic, topicConns);
  }
  topicConns.add(connId);
}

function removeTopicLink(
  connsByTopic: Map<string, Set<string>>,
  topicsByConn: Map<string, Set<string>>,
  connId: string,
  topic: Topic
): void {
  const connTopics = topicsByConn.get(connId);
  if (connTopics !== undefined) {
    connTopics.delete(topic);
    if (connTopics.size === 0) topicsByConn.delete(connId);
  }
  const topicConns = connsByTopic.get(topic);
  if (topicConns !== undefined) {
    topicConns.delete(connId);
    if (topicConns.size === 0) connsByTopic.delete(topic);
  }
}

type AttachmentStoreState = {
  hydrated: boolean;
  readonly ctx: HubDurableObjectState;
  readonly grantsByConn: Map<string, readonly Topic[] | null>;
  readonly connsByTopic: Map<string, Set<string>>;
  readonly topicsByConn: Map<string, Set<string>>;
};

function hydrateAttachments(state: AttachmentStoreState): void {
  if (state.hydrated) return;
  state.hydrated = true;
  for (const ws of state.ctx.getWebSockets()) {
    const attachment = parseSocketAttachment(
      hibernatableOf(ws).deserializeAttachment()
    );
    if (attachment === null) continue;
    state.grantsByConn.set(attachment.connId, attachment.grants);
    for (const topic of attachment.topics) {
      addTopicLink(
        state.connsByTopic,
        state.topicsByConn,
        attachment.connId,
        topic
      );
    }
  }
}

function persistSocketAttachment(
  state: AttachmentStoreState,
  connId: string
): void {
  const grants = state.grantsByConn.get(connId);
  if (grants === undefined) return;
  const [ws] = state.ctx.getWebSockets(connId);
  if (ws === undefined) return;
  const topics = state.topicsByConn.get(connId);
  const attachment: SocketAttachment = {
    connId,
    grants,
    topics: topics === undefined ? [] : [...topics],
  };
  hibernatableOf(ws).serializeAttachment(attachment);
}

function applyPutEntry(
  state: AttachmentStoreState,
  key: string,
  value: unknown
): string | null {
  if (key.startsWith(CONN_PREFIX)) {
    const connId = key.slice(CONN_PREFIX.length);
    const grants = readStoredGrants(value);
    if (grants === undefined) return null;
    state.grantsByConn.set(connId, grants);
    return connId;
  }
  const link = parseOwnedKey(key) ?? parseSubscriberKey(key);
  if (link === null) return null;
  addTopicLink(state.connsByTopic, state.topicsByConn, link.connId, link.topic);
  return link.connId;
}

function removeConnectionState(
  state: AttachmentStoreState,
  connId: string
): void {
  state.grantsByConn.delete(connId);
  const topics = state.topicsByConn.get(connId);
  if (topics === undefined) return;
  for (const topic of [...topics]) {
    removeTopicLink(state.connsByTopic, state.topicsByConn, connId, topic);
  }
}

function applyDeleteKey(
  state: AttachmentStoreState,
  key: string,
  dirty: Set<string>
): void {
  if (key.startsWith(CONN_PREFIX)) {
    const connId = key.slice(CONN_PREFIX.length);
    removeConnectionState(state, connId);
    dirty.delete(connId);
    return;
  }
  const link = parseOwnedKey(key) ?? parseSubscriberKey(key);
  if (link === null) return;
  removeTopicLink(
    state.connsByTopic,
    state.topicsByConn,
    link.connId,
    link.topic
  );
  if (state.grantsByConn.has(link.connId)) dirty.add(link.connId);
}

function listAttachmentKeys(
  state: AttachmentStoreState,
  prefix: string
): readonly string[] {
  if (prefix.startsWith(SUB_PREFIX) && prefix.endsWith('|')) {
    const topic = prefix.slice(SUB_PREFIX.length, -1);
    const conns = state.connsByTopic.get(topic);
    return conns === undefined
      ? []
      : [...conns].map((connId) => `${prefix}${connId}`);
  }
  if (prefix.startsWith(OWN_PREFIX) && prefix.endsWith('|')) {
    const connId = prefix.slice(OWN_PREFIX.length, -1);
    const topics = state.topicsByConn.get(connId);
    return topics === undefined
      ? []
      : [...topics].map((topic) => `${prefix}${topic}`);
  }
  return [];
}

function createAttachmentHubStore(ctx: HubDurableObjectState): HubStore {
  const state: AttachmentStoreState = {
    hydrated: false,
    ctx,
    grantsByConn: new Map(),
    connsByTopic: new Map(),
    topicsByConn: new Map(),
  };

  return {
    get: (key) => {
      hydrateAttachments(state);
      if (!key.startsWith(CONN_PREFIX)) return Promise.resolve(undefined);
      const connId = key.slice(CONN_PREFIX.length);
      if (!state.grantsByConn.has(connId)) return Promise.resolve(undefined);
      return Promise.resolve({
        grants: state.grantsByConn.get(connId) ?? null,
      });
    },
    put: (entries) =>
      new Promise<void>((resolve) => {
        hydrateAttachments(state);
        const dirty = new Set<string>();
        for (const [key, value] of Object.entries(entries)) {
          const connId = applyPutEntry(state, key, value);
          if (connId !== null) dirty.add(connId);
        }
        for (const connId of dirty) persistSocketAttachment(state, connId);

        resolve();
      }),
    delete: (keys) =>
      new Promise<void>((resolve) => {
        hydrateAttachments(state);
        const dirty = new Set<string>();
        for (const key of keys) applyDeleteKey(state, key, dirty);
        for (const connId of dirty) persistSocketAttachment(state, connId);

        resolve();
      }),
    keys: (prefix) =>
      new Promise((resolve) => {
        hydrateAttachments(state);
        resolve(listAttachmentKeys(state, prefix));
      }),
  };
}

function isHibernatableSocket(ws: WebSocket): ws is HibernatableSocket {
  return (
    'serializeAttachment' in ws &&
    typeof ws.serializeAttachment === 'function' &&
    'deserializeAttachment' in ws &&
    typeof ws.deserializeAttachment === 'function'
  );
}

function hibernatableOf(ws: WebSocket): HibernatableSocket {
  if (!isHibernatableSocket(ws)) {
    throw new Error('WebSocket does not support hibernation attachments');
  }
  return ws;
}

function connIdOf(ws: WebSocket): string | null {
  const attachment = hibernatableOf(ws).deserializeAttachment();
  if (typeof attachment !== 'object' || attachment === null) return null;
  const connId: unknown =
    'connId' in attachment ? attachment.connId : undefined;
  return typeof connId === 'string' ? connId : null;
}

function socketOf(
  ctx: HubDurableObjectState,
  connId: string
): HubSocket | null {
  const [ws] = ctx.getWebSockets(connId);
  if (ws === undefined) return null;
  return {
    send: (raw) => ws.send(raw),
    close: (code, reason) => ws.close(code, reason),
  };
}

function installAutoResponse(ctx: HubDurableObjectState): void {
  const Pair = autoResponsePairCtor();
  if (Pair === undefined) return;
  ctx.setWebSocketAutoResponse?.(new Pair(KEEPALIVE_PING, KEEPALIVE_PONG));
}

async function publishBatchOver(
  hub: PubSubHub,
  request: Request
): Promise<Response> {
  const messages = await readHubPublishBatch(request);
  if (messages === null) return new Response(null, { status: 400 });
  await hub.publishBatch(messages);
  return new Response(null, { status: 204 });
}

async function publishOver(
  hub: PubSubHub,
  request: Request
): Promise<Response> {
  const publish = await readHubPublish(request);
  if (publish === null) return new Response(null, { status: 400 });
  await hub.publish(publish.topic, publish.data);
  return new Response(null, { status: 204 });
}

async function acceptUpgrade(
  ctx: HubDurableObjectState,
  config: HubDurableObjectConfig,
  hub: PubSubHub,
  request: Request
): Promise<Response> {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
    return new Response('Expected WebSocket upgrade', { status: 426 });
  }
  const grants = decodeHubGrants(request.headers.get(HUB_GRANTS_HEADER));
  const Pair = webSocketPairCtor();
  if (grants === undefined || Pair === undefined) {
    return new Response(null, { status: 400 });
  }
  const [client, server] = new Pair();
  const connId = config.createId();
  const initialAttachment: SocketAttachment = {
    connId,
    grants,
    topics: [],
  };
  hibernatableOf(server).serializeAttachment(initialAttachment);
  ctx.acceptWebSocket(server, [connId]);
  await hub.open(connId, grants);
  const upgrade: UpgradeResponseInit = { status: 101, webSocket: client };
  return new Response(null, upgrade);
}

export function createHubDurableObjectClass(config: HubDurableObjectConfig) {
  return class PubSubHubHost {
    private readonly hub: PubSubHub;
    private residencyTimer: unknown;

    constructor(private readonly ctx: HubDurableObjectState) {
      this.hub = new PubSubHub({
        store: createAttachmentHubStore(ctx),
        socket: (connId) => socketOf(ctx, connId),
        logger: config.logger,
      });
      installAutoResponse(ctx);
    }

    private stayResident(): void {
      const residency = config.residency;
      if (residency === undefined) return;
      residency.timers.clearTimeout(this.residencyTimer);
      this.residencyTimer = residency.timers.setTimeout(
        () => undefined,
        residency.idleMs
      );
    }

    async fetch(request: Request): Promise<Response> {
      this.stayResident();
      const path = new URL(request.url).pathname;
      if (path === HUB_PUBLISH_PATH && request.method === 'POST') {
        return await publishOver(this.hub, request);
      }
      if (path === HUB_PUBLISH_BATCH_PATH && request.method === 'POST') {
        return await publishBatchOver(this.hub, request);
      }
      return await acceptUpgrade(this.ctx, config, this.hub, request);
    }

    async webSocketMessage(
      ws: WebSocket,
      message: string | ArrayBuffer
    ): Promise<void> {
      const connId = connIdOf(ws);
      if (connId === null || typeof message !== 'string') return;
      await this.hub.message(connId, message);
    }

    async webSocketClose(ws: WebSocket): Promise<void> {
      const connId = connIdOf(ws);
      if (connId !== null) await this.hub.close(connId);
    }

    async webSocketError(ws: WebSocket): Promise<void> {
      await this.webSocketClose(ws);
    }
  };
}
