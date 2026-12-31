import type { RoomModuleName } from '@platform/room-shared/types';

type DurableObjectKvListOptions = {
  start?: string;
  startAfter?: string;
  end?: string;
  prefix?: string;
  reverse?: boolean;
  limit?: number;
};

export interface DurableObjectKvTransaction {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  put(entries: Record<string, unknown>): Promise<void>;
  delete(key: string): Promise<boolean>;
  list<T = unknown>(
    options?: DurableObjectKvListOptions
  ): Promise<Map<string, T>>;
}

export interface DurableObjectKvStorage extends DurableObjectKvTransaction {
  transaction<T>(
    body: (tx: DurableObjectKvTransaction) => Promise<T>
  ): Promise<T>;
  deleteAll(): Promise<void>;
  setAlarm?(ms: number): Promise<void>;
  getAlarm?(): Promise<number | null>;
  deleteAlarm?(): Promise<void>;
}

export type HibernatableWebSocket = WebSocket & {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
};

export interface DurableObjectInstanceState {
  acceptWebSocket(ws: WebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): WebSocket[];
  setWebSocketAutoResponse?(pair: unknown): void;
  readonly storage: DurableObjectKvStorage;
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
  waitUntil(promise: Promise<unknown>): void;
}

export interface DurableObjectInstance {
  fetch(request: Request): Promise<Response>;
  webSocketMessage?(
    ws: WebSocket,
    message: string | ArrayBuffer
  ): void | Promise<void>;
  webSocketClose?(
    ws: WebSocket,
    code: number,
    reason: string
  ): void | Promise<void>;
  webSocketError?(ws: WebSocket, error: unknown): void | Promise<void>;
  alarm?(): void | Promise<void>;
}

export type DurableObjectTelemetry = {
  readonly flushWith: (waitUntil: (promise: Promise<unknown>) => void) => void;
};

export type RoomUsageTrigger = 'last_detach' | 'forgotten';

export type RoomUsageSummary = {
  readonly event: 'room.usage_summary';
  readonly moduleName: RoomModuleName;
  readonly trigger: RoomUsageTrigger;
  readonly storageWrites: number;
  readonly storageReads: number;
  readonly connectionsOpened: number;
  readonly commandsHandled: number;
  readonly awakeMs: number;
  readonly hibernationRestores: number;
};

export type RoomUsageSink = (summary: RoomUsageSummary) => void;

export type DurableObjectClass<Env = unknown> = new (
  ctx: DurableObjectInstanceState,
  env: Env
) => DurableObjectInstance;

declare const WebSocketPair: unknown;

type WebSocketPairCtor = new () => readonly [WebSocket, WebSocket];

function isWebSocketPairCtor(value: unknown): value is WebSocketPairCtor {
  return typeof value === 'function';
}

export function newWebSocketPair(): readonly [WebSocket, WebSocket] {
  const Ctor: unknown =
    typeof WebSocketPair === 'undefined' ? undefined : WebSocketPair;
  if (!isWebSocketPairCtor(Ctor)) {
    throw new Error(
      'WebSocketPair is not available; createDurableObjectAdapter must run inside a Cloudflare Worker'
    );
  }
  return new Ctor();
}

export type WebSocketUpgradeResponseInit = ResponseInit & {
  webSocket?: WebSocket;
};
