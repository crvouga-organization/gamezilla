import { expect } from 'bun:test';
import { serialize } from 'node:v8';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { encodeRoomGrants } from '@platform/room-server/grants-header';
import type { LogEntry } from '@platform/room-shared/types';
import {
  MAX_UNSAVED_READ_ENTRIES,
  returnedEntries,
  type Unsaved,
} from '@platform/room-shared/unsaved';
import {
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import { SPACE_ROOM_SCHEMA_VERSION } from '@product/app-module-shared/room-schema';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { createRoomServerDurableObject } from '@product/room-app-server/create-room-server-durable-object';
import type {
  DurableObjectInstance,
  DurableObjectInstanceState,
} from '@product/room-app-server/lazy-room-server-durable-object';
import { ApplySpaceMembership } from '@product/spaces-shared/space-service-command';

type DurableObjectKvStorage = DurableObjectInstanceState['storage'];
type DurableObjectKvTransaction = Parameters<
  Parameters<DurableObjectKvStorage['transaction']>[0]
>[0];

type GlobalsWithPair = {
  WebSocketPair?: unknown;
  [name: string]: unknown;
};

const START_MS = 1_800_000_000_000;
const TOPIC = 'space:friend-do-writes-test';
const MAX_ATTACHMENT_BYTES = 16_384;

export const ALICE_ID = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
export const BOB_ID = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';
export const HOST_GRANTS = [
  PERMISSION.spacesParticipate,
  PERMISSION.spacesRunRoom,
  PERMISSION.spacesSelectGame,
  PERMISSION.spacesShowScreen,
  PERMISSION.gameSessionCreate,
  PERMISSION.gameSessionJoin,
  PERMISSION.gameSessionPlay,
  PERMISSION.gameSessionWatch,
];
export const GUEST_GRANTS = [
  PERMISSION.spacesParticipate,
  PERMISSION.gameSessionJoin,
  PERMISSION.gameSessionPlay,
  PERMISSION.gameSessionWatch,
];

class CountingKv implements DurableObjectKvStorage {
  readonly data = new Map<string, unknown>();
  rowsWritten = 0;
  async get<T>(key: string): Promise<T | undefined>;
  async get(key: string): Promise<unknown> {
    const value = this.data.get(key);
    return value === undefined ? undefined : structuredClone(value);
  }
  async put(key: string, value: unknown): Promise<void>;
  async put(entries: Record<string, unknown>): Promise<void>;
  async put(
    key: string | Record<string, unknown>,
    value?: unknown
  ): Promise<void> {
    if (typeof key === 'string') {
      this.rowsWritten += 1;
      this.data.set(key, structuredClone(value));
      return;
    }
    const entries = Object.entries(key);
    this.rowsWritten += entries.length;
    for (const [k, v] of entries) this.data.set(k, structuredClone(v));
  }
  async delete(key: string): Promise<boolean> {
    this.rowsWritten += 1;
    return this.data.delete(key);
  }
  async deleteAll(): Promise<void> {
    this.rowsWritten += 1;
    this.data.clear();
  }
  async list<T>(options?: {
    readonly prefix?: string;
    readonly startAfter?: string;
    readonly limit?: number;
    readonly reverse?: boolean;
  }): Promise<Map<string, T>>;
  async list(options?: {
    readonly prefix?: string;
    readonly startAfter?: string;
    readonly limit?: number;
    readonly reverse?: boolean;
  }): Promise<Map<string, unknown>> {
    const prefix = options?.prefix ?? '';
    let keys = [...this.data.keys()].filter((k) => k.startsWith(prefix)).sort();
    if (options?.startAfter !== undefined)
      keys = keys.filter((k) => k > (options.startAfter ?? ''));
    if (options?.reverse === true) keys.reverse();
    if (options?.limit !== undefined) keys = keys.slice(0, options.limit);
    const out = new Map<string, unknown>();
    for (const k of keys) out.set(k, structuredClone(this.data.get(k)));
    return out;
  }
  async transaction<T>(
    body: (tx: DurableObjectKvTransaction) => Promise<T>
  ): Promise<T> {
    return body(this);
  }
}

export type PeerHandle = {
  readonly person: string;
  readonly clientId: string;
  readonly ws: WebSocket;
  readonly log: LogEntry[];
  readonly rejected: unknown[];
  unsaved: Unsaved | null;
  tags: string[];
};

function makeFakeSocket(onFrame: (raw: string) => void): WebSocket {
  let attachment: unknown = null;
  const socket: WebSocket = Object.create(null);
  return Object.assign(socket, {
    readyState: 1,
    send: (data: unknown) => {
      if (typeof data === 'string') onFrame(data);
    },
    close: () => {
      Object.defineProperty(socket, 'readyState', {
        value: 3,
        configurable: true,
      });
    },
    serializeAttachment: (value: unknown) => {
      if (serialize(value).byteLength > MAX_ATTACHMENT_BYTES)
        throw new Error('WebSocket attachment exceeds 16,384 B cap');
      attachment = structuredClone(value);
    },
    deserializeAttachment: () => structuredClone(attachment),
  });
}

async function withWebSocketPair<T>(
  server: WebSocket,
  run: () => Promise<T>
): Promise<T> {
  const globals: GlobalsWithPair = globalThis;
  const saved = globals.WebSocketPair;
  const client = makeFakeSocket(() => undefined);
  globals.WebSocketPair = function Pair() {
    return [client, server];
  };
  try {
    return await run();
  } finally {
    globals.WebSocketPair = saved;
  }
}

async function settlePending(pending: Promise<unknown>[]): Promise<void> {
  for (let round = 0; round < 10; round += 1) {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    if (pending.length === 0) break;
    await Promise.all(pending.splice(0, pending.length));
  }
}

function applyWireFrame(peer: PeerHandle, raw: string): void {
  const frame = parseServerToClientWire(JSON.parse(raw));
  if (frame === null) return;
  if (frame.kind === ROOM_WIRE_KIND.rejected) {
    peer.rejected.push(frame);
    return;
  }
  if (
    frame.kind !== ROOM_WIRE_KIND.welcome &&
    frame.kind !== ROOM_WIRE_KIND.committed
  )
    return;
  const seen = new Set(peer.log.map((e) => e.seq));
  for (const entry of frame.entries)
    if (!seen.has(entry.seq)) peer.log.push(entry);
  peer.log.sort((a, b) => a.seq - b.seq);
  peer.unsaved = frame.unsaved ?? null;
}

function buildDoState(
  kv: CountingKv,
  peers: Set<PeerHandle>,
  pending: Promise<unknown>[]
): DurableObjectInstanceState {
  return {
    storage: kv,
    acceptWebSocket: (ws, tags = []) => {
      for (const peer of peers) if (peer.ws === ws) peer.tags = [...tags];
    },
    getWebSockets: (tag) =>
      [...peers]
        .filter((p) =>
          tag === undefined ? p.tags.length > 0 : p.tags.includes(tag)
        )
        .map((p) => p.ws),
    blockConcurrencyWhile: (fn) => fn(),
    waitUntil: (work) => {
      pending.push(Promise.resolve(work));
    },
  };
}

type HarnessCtx = {
  readonly peers: Set<PeerHandle>;
  readonly pending: Promise<unknown>[];
  readonly createId: () => string;
  readonly now: () => number;
  readonly room: () => DurableObjectInstance;
};

async function openPeerSocket(
  ctx: HarnessCtx,
  person: string,
  grants: readonly string[],
  prior?: PeerHandle
): Promise<PeerHandle> {
  const clientId = prior?.clientId ?? `${ctx.createId()}.c`;
  let peerRef: PeerHandle | undefined;
  const ws = makeFakeSocket((raw) => {
    if (peerRef !== undefined) applyWireFrame(peerRef, raw);
  });
  const peer: PeerHandle = {
    person,
    clientId,
    ws,
    log: prior ? [...prior.log] : [],
    rejected: [],
    unsaved: prior?.unsaved ?? null,
    tags: [],
  };
  peerRef = peer;
  ctx.peers.add(peer);
  const req = new Request(
    `https://room.internal/room?module=space&topic=${TOPIC}&roomSchema=${SPACE_ROOM_SCHEMA_VERSION}`,
    {
      headers: {
        Upgrade: 'websocket',
        'x-actor-id': person,
        'x-actor-client-id': clientId,
        'x-actor-grants': encodeRoomGrants(grants),
      },
    }
  );
  await withWebSocketPair(ws, () => ctx.room().fetch(req));
  await settlePending(ctx.pending);
  const returned = returnedEntries(peer.unsaved, peer.log);
  await ctx.room().webSocketMessage?.(
    ws,
    JSON.stringify({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.sync,
      fromSeq: peer.log.at(-1)?.seq ?? 0,
      keepsEntries: true,
      entryLimit: MAX_UNSAVED_READ_ENTRIES,
      ...(returned === null ? {} : { returns: returned }),
    })
  );
  await settlePending(ctx.pending);
  return peer;
}

export function isPlainRecord(
  value: unknown
): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function sendPeerDevice(
  ctx: HarnessCtx,
  peer: PeerHandle,
  token: string,
  command: { readonly type: string; readonly payload: unknown }
): Promise<void> {
  await ctx.room().webSocketMessage?.(
    peer.ws,
    JSON.stringify({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.command,
      id: ctx.createId(),
      ts: ctx.now(),
      payload: {
        type: 'space-device-cmd/command',
        payload: {
          clientId: peer.clientId,
          token,
          command,
        },
      },
    })
  );
  await settlePending(ctx.pending);
  expect(peer.rejected).toEqual([]);
}

async function callRoomService(
  ctx: HarnessCtx,
  body: Record<string, unknown>
): Promise<Response> {
  const res = await ctx.room().fetch(
    new Request(
      `https://room.internal/room-service?module=space&topic=${TOPIC}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
    )
  );
  await settlePending(ctx.pending);
  return res;
}

async function readRoomStateJson(
  ctx: HarnessCtx
): Promise<Record<string, unknown>> {
  const res = await callRoomService(ctx, { operation: 'read' });
  const raw: unknown = await res.json();
  if (!isPlainRecord(raw)) throw new Error('expected plain room state');
  return raw;
}

export type FriendDoHarness = ReturnType<typeof makeFriendDoHarness>;

export function makeFriendDoHarness() {
  const { clock, timers } = createHarnessClock({ startMs: START_MS });
  const kv = new CountingKv();
  let seqId = 0;
  const createId = () =>
    `7c9e6679-7425-40de-944b-${String(++seqId).padStart(12, '0')}`;
  const RoomClass = createRoomServerDurableObject(
    { clock, timers, createId, random: () => 0.5, seed: 1n },
    () => ({ log: () => undefined, flushWith: () => undefined })
  );
  const peers = new Set<PeerHandle>();
  const pending: Promise<unknown>[] = [];
  let room: DurableObjectInstance = new RoomClass(
    buildDoState(kv, peers, pending),
    {}
  );
  const ctx: HarnessCtx = {
    peers,
    pending,
    createId,
    now: () => clock.now(),
    room: () => room,
  };
  return {
    kv,
    clock,
    service: (body: Record<string, unknown>) => callRoomService(ctx, body),
    readState: () => readRoomStateJson(ctx),
    connect: (person: string, grants: readonly string[], prior?: PeerHandle) =>
      openPeerSocket(ctx, person, grants, prior),
    sendDevice: (
      peer: PeerHandle,
      token: string,
      command: { readonly type: string; readonly payload: unknown }
    ) => sendPeerDevice(ctx, peer, token, command),
    closePeer: async (peer: PeerHandle) => {
      peers.delete(peer);
      await room.webSocketClose?.(peer.ws, 1000, 'done');
      await settlePending(pending);
    },
    crashRoom: () => {
      peers.clear();
      room = new RoomClass(buildDoState(kv, peers, pending), {});
    },
  };
}

export function deviceTokenFrom(
  log: readonly LogEntry[],
  person: string
): string {
  for (let i = log.length - 1; i >= 0; i -= 1) {
    const ev = log[i]?.event;
    if (
      ev?.type === 'space-device-evt/control-changed' &&
      isPlainRecord(ev.payload) &&
      ev.payload['memberId'] === person &&
      typeof ev.payload['token'] === 'string'
    )
      return ev.payload['token'];
  }
  throw new Error(`device token missing for ${person}`);
}

export async function joinSeat(
  h: FriendDoHarness,
  memberId: string,
  commandId: string
): Promise<void> {
  await h.service({
    operation: 'send',
    commandId,
    payload: ApplySpaceMembership({ memberId, change: 'joined', revision: 0 }),
  });
}
