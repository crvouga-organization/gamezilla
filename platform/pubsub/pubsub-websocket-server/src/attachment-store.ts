import type { Topic } from '@platform/pubsub-shared/topic';
import { CONNECTION_PREFIX, type HubStore } from './hub';
import {
  decodeHubMuxIdentity,
  encodeHubMuxIdentity,
  type HubMuxIdentity,
  parseStoredMuxIdentity,
} from './hub-listen-only';

type HibernatableSocket = WebSocket & {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
};

export type SocketNote = {
  readonly connId: string;
  readonly grants: readonly Topic[] | null;
  readonly topics: readonly Topic[];
  readonly listenOnly?: boolean | undefined;
  readonly mux?: boolean | undefined;
  readonly identity?: HubMuxIdentity | undefined;
};

type SocketHolder = {
  getWebSockets(tag?: string): WebSocket[];
};

const SUB_PREFIX = 'sub|';
const OWN_PREFIX = 'own|';
const GRANTS_BYTES_AT_MOST = 1_800;
const BYTES_BESIDE_A_TOPIC = 8;

function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string')
  );
}

function bytesOf(topic: Topic): number {
  const isPlain = [...topic].every((letter) => letter.charCodeAt(0) <= 0xff);
  return topic.length * (isPlain ? 1 : 2) + BYTES_BESIDE_A_TOPIC;
}

export function grantsThatFit(
  grants: readonly Topic[] | null,
  reservedBytes = 0
): readonly Topic[] | null {
  if (grants === null) return null;
  const budget = Math.max(0, GRANTS_BYTES_AT_MOST - reservedBytes);
  let bytes = 0;
  const tooMany = grants.findIndex((topic) => {
    bytes += bytesOf(topic);
    return bytes > budget;
  });
  return tooMany === -1 ? grants : grants.slice(0, tooMany);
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

export function connIdOf(ws: WebSocket): string | null {
  const attachment = hibernatableOf(ws).deserializeAttachment();
  if (typeof attachment !== 'object' || attachment === null) return null;
  const connId: unknown =
    'connId' in attachment ? attachment.connId : undefined;
  return typeof connId === 'string' ? connId : null;
}

export function noteSocket(
  ws: WebSocket,
  { connId, grants, topics, listenOnly, mux, identity }: SocketNote
): void {
  hibernatableOf(ws).serializeAttachment({
    connId,
    grants,
    topics: topics.map((topic) => {
      const at = grants?.indexOf(topic) ?? -1;
      return at === -1 ? topic : at;
    }),
    ...(listenOnly === true ? { listenOnly: true } : {}),
    ...(mux === true && identity !== undefined
      ? { mux: true, id: encodeHubMuxIdentity(identity) }
      : {}),
  });
}

function topicsIn(
  value: unknown,
  grants: readonly Topic[] | null
): readonly Topic[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    const topic = typeof item === 'number' ? grants?.[item] : item;
    return typeof topic === 'string' ? [topic] : [];
  });
}

function readListenOnlyFlag(value: object): boolean {
  return 'listenOnly' in value && value.listenOnly === true;
}

function readMuxMeta(value: object): {
  readonly mux: boolean;
  readonly identity?: HubMuxIdentity;
} {
  if (!('mux' in value) || value.mux !== true) return { mux: false };
  const raw = 'id' in value && typeof value.id === 'string' ? value.id : null;
  const identity = decodeHubMuxIdentity(raw);
  return identity === null ? { mux: false } : { mux: true, identity };
}

function noteMeta(value: object): Partial<SocketNote> {
  const meta = readMuxMeta(value);
  return {
    ...(readListenOnlyFlag(value) ? { listenOnly: true } : {}),
    ...(meta.mux && meta.identity !== undefined
      ? { mux: true, identity: meta.identity }
      : {}),
  };
}

export function readSocketNote(ws: WebSocket): SocketNote | null {
  const value = hibernatableOf(ws).deserializeAttachment();
  if (typeof value !== 'object' || value === null) return null;
  const connId: unknown = 'connId' in value ? value.connId : undefined;
  if (typeof connId !== 'string') return null;
  const grants: unknown = 'grants' in value ? value.grants : undefined;
  if (grants !== null && !isStringArray(grants)) return null;
  const topics = topicsIn('topics' in value ? value.topics : [], grants);
  return { connId, grants, topics, ...noteMeta(value) };
}

function readStoredIdentity(
  value: object,
  mux: boolean
): HubMuxIdentity | null {
  if (!mux) return null;
  return parseStoredMuxIdentity(
    'identity' in value ? value.identity : undefined
  );
}

function readStoredConnection(value: unknown):
  | {
      readonly grants: readonly Topic[] | null;
      readonly listenOnly: boolean;
      readonly mux: boolean;
      readonly identity?: HubMuxIdentity;
    }
  | undefined {
  if (typeof value !== 'object' || value === null || !('grants' in value)) {
    return undefined;
  }
  const grants: unknown = value.grants;
  if (grants !== null && !isStringArray(grants)) return undefined;
  const identity = readStoredIdentity(
    value,
    'mux' in value && value.mux === true
  );
  return {
    grants,
    listenOnly: readListenOnlyFlag(value),
    mux: identity !== null,
    ...(identity !== null ? { identity } : {}),
  };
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
  readonly ctx: SocketHolder;
  readonly grantsByConn: Map<string, readonly Topic[] | null>;
  readonly listenOnlyConns: Set<string>;
  readonly muxByConn: Map<string, HubMuxIdentity>;
  readonly connsByTopic: Map<string, Set<string>>;
  readonly topicsByConn: Map<string, Set<string>>;
};

function hydrateAttachments(state: AttachmentStoreState): void {
  if (state.hydrated) return;
  state.hydrated = true;
  for (const ws of state.ctx.getWebSockets()) {
    const note = readSocketNote(ws);
    if (note === null) continue;
    state.grantsByConn.set(note.connId, note.grants);
    if (note.listenOnly === true) state.listenOnlyConns.add(note.connId);
    if (note.mux === true && note.identity !== undefined) {
      state.muxByConn.set(note.connId, note.identity);
    }
    for (const topic of note.topics) {
      addTopicLink(state.connsByTopic, state.topicsByConn, note.connId, topic);
    }
  }
}

function persistSocketNote(state: AttachmentStoreState, connId: string): void {
  const grants = state.grantsByConn.get(connId);
  if (grants === undefined) return;
  const [ws] = state.ctx.getWebSockets(connId);
  if (ws === undefined) return;
  const topics = [...(state.topicsByConn.get(connId) ?? [])];
  const identity = state.muxByConn.get(connId);
  noteSocket(ws, {
    connId,
    grants,
    topics,
    ...(state.listenOnlyConns.has(connId) ? { listenOnly: true } : {}),
    ...(identity !== undefined ? { mux: true, identity } : {}),
  });
}

function applyPutEntry(
  state: AttachmentStoreState,
  key: string,
  value: unknown
): string | null {
  if (key.startsWith(CONNECTION_PREFIX)) {
    const connId = key.slice(CONNECTION_PREFIX.length);
    const stored = readStoredConnection(value);
    if (stored === undefined) return null;
    state.grantsByConn.set(connId, stored.grants);
    if (stored.listenOnly) state.listenOnlyConns.add(connId);
    else state.listenOnlyConns.delete(connId);
    if (stored.mux && stored.identity !== undefined) {
      state.muxByConn.set(connId, stored.identity);
    } else {
      state.muxByConn.delete(connId);
    }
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
  state.listenOnlyConns.delete(connId);
  state.muxByConn.delete(connId);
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
  if (key.startsWith(CONNECTION_PREFIX)) {
    const connId = key.slice(CONNECTION_PREFIX.length);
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
  if (prefix === CONNECTION_PREFIX) {
    return [...state.grantsByConn.keys()].map(
      (connId) => `${CONNECTION_PREFIX}${connId}`
    );
  }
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

export function createAttachmentHubStore(ctx: SocketHolder): HubStore {
  const state: AttachmentStoreState = {
    hydrated: false,
    ctx,
    grantsByConn: new Map(),
    listenOnlyConns: new Set(),
    muxByConn: new Map(),
    connsByTopic: new Map(),
    topicsByConn: new Map(),
  };

  return {
    get: async (key) => {
      hydrateAttachments(state);
      if (!key.startsWith(CONNECTION_PREFIX)) return undefined;
      const connId = key.slice(CONNECTION_PREFIX.length);
      if (!state.grantsByConn.has(connId)) return undefined;
      const grants = state.grantsByConn.get(connId) ?? null;
      const identity = state.muxByConn.get(connId);
      return {
        grants,
        ...(state.listenOnlyConns.has(connId) ? { listenOnly: true } : {}),
        ...(identity !== undefined ? { mux: true, identity } : {}),
      };
    },
    put: async (entries) => {
      hydrateAttachments(state);
      const dirty = new Set<string>();
      for (const [key, value] of Object.entries(entries)) {
        const connId = applyPutEntry(state, key, value);
        if (connId !== null) dirty.add(connId);
      }
      for (const connId of dirty) persistSocketNote(state, connId);
    },
    delete: async (keys) => {
      hydrateAttachments(state);
      const dirty = new Set<string>();
      for (const key of keys) applyDeleteKey(state, key, dirty);
      for (const connId of dirty) persistSocketNote(state, connId);
    },
    keys: async (prefix) => {
      hydrateAttachments(state);
      return listAttachmentKeys(state, prefix);
    },
    connections: async () => {
      hydrateAttachments(state);
      return state.grantsByConn.size;
    },
  };
}
