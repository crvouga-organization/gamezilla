import type { RoomAuthorityIndex } from '@product/room-app-shared/create-room-service';

export const ROOM_AUTHORITY_HUB_NAME = 'hub';
const ROOM_AUTHORITY_SET_PATH = '/__room-authority/set';
const ROOM_AUTHORITY_QUERY_PATH = '/__room-authority/query';

export function isRoomAuthorityPath(pathname: string): boolean {
  return (
    pathname === ROOM_AUTHORITY_SET_PATH ||
    pathname === ROOM_AUTHORITY_QUERY_PATH
  );
}

const ROOM_AUTHORITY_KEY_PREFIX = 'room-authority:';
const HUB_ORIGIN = 'https://pubsub-hub';

export type RoomAuthorityHubNamespace = {
  idFromName(name: string): object;
  get(
    id: object,
    options?: { readonly locationHint?: string }
  ): { fetch(request: Request): Promise<Response> };
};

export type RoomAuthorityStorage = {
  put(entries: Record<string, unknown>): Promise<void>;
  delete(keys: string[]): Promise<number>;
  list(options: { readonly prefix: string }): Promise<Map<string, unknown>>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseSetBody(
  body: unknown
): { readonly topic: string; readonly online: boolean } | null {
  if (!isRecord(body)) return null;
  const topic = body['topic'];
  const online = body['online'];
  if (typeof topic !== 'string' || topic.length === 0) return null;
  if (typeof online !== 'boolean') return null;
  return { topic, online };
}

function parseQueryBody(body: unknown): readonly string[] | null {
  if (!isRecord(body) || !Array.isArray(body['topics'])) return null;
  const topics: string[] = [];
  for (const item of body['topics']) {
    if (typeof item !== 'string') return null;
    if (item.length > 0) topics.push(item);
  }
  return topics;
}

function createOnlineSetLoader(storage: RoomAuthorityStorage) {
  let online: Set<string> | undefined;
  let loading: Promise<Set<string>> | undefined;
  return (): Promise<Set<string>> => {
    if (online !== undefined) return Promise.resolve(online);
    loading ??= storage
      .list({ prefix: ROOM_AUTHORITY_KEY_PREFIX })
      .then((entries) => {
        const next = new Set<string>();
        for (const key of entries.keys()) {
          if (key.startsWith(ROOM_AUTHORITY_KEY_PREFIX)) {
            const topic = key.slice(ROOM_AUTHORITY_KEY_PREFIX.length);
            if (topic.length > 0) next.add(topic);
          }
        }
        online = next;
        return next;
      })
      .catch((error: unknown) => {
        loading = undefined;
        throw error;
      });
    return loading;
  };
}

async function handleSetRequest(
  request: Request,
  storage: RoomAuthorityStorage,
  load: () => Promise<Set<string>>
): Promise<Response> {
  const parsed = parseSetBody(await request.json().catch(() => null));
  if (parsed === null) return new Response(null, { status: 400 });
  const active = await load();
  const key = `${ROOM_AUTHORITY_KEY_PREFIX}${parsed.topic}`;
  if (parsed.online) {
    if (!active.has(parsed.topic)) {
      active.add(parsed.topic);
      await storage.put({ [key]: 1 });
    }
  } else if (active.delete(parsed.topic)) {
    await storage.delete([key]);
  }
  return new Response(null, { status: 204 });
}

async function handleQueryRequest(
  request: Request,
  load: () => Promise<Set<string>>
): Promise<Response> {
  const topics = parseQueryBody(await request.json().catch(() => null));
  if (topics === null) return new Response(null, { status: 400 });
  const active = await load();
  const seen = new Set<string>();
  const matched: string[] = [];
  for (const topic of topics) {
    if (!seen.has(topic) && active.has(topic)) {
      seen.add(topic);
      matched.push(topic);
    }
  }
  return Response.json({ online: matched });
}

export function createRoomAuthorityStore(storage: RoomAuthorityStorage) {
  const load = createOnlineSetLoader(storage);
  return {
    async fetch(request: Request): Promise<Response> {
      if (request.method !== 'POST') {
        return new Response(null, { status: 405 });
      }
      const path = new URL(request.url).pathname;
      if (path === ROOM_AUTHORITY_SET_PATH) {
        return handleSetRequest(request, storage, load);
      }
      if (path === ROOM_AUTHORITY_QUERY_PATH) {
        return handleQueryRequest(request, load);
      }
      return new Response(null, { status: 404 });
    },
  };
}

function hubStub(hub: RoomAuthorityHubNamespace) {
  return hub.get(hub.idFromName(ROOM_AUTHORITY_HUB_NAME), {
    locationHint: 'enam',
  });
}

export async function reportRoomAuthority(
  hub: RoomAuthorityHubNamespace | undefined,
  topic: string,
  online: boolean
): Promise<void> {
  if (hub === undefined || topic.length === 0) return;
  try {
    const response = await hubStub(hub).fetch(
      new Request(`${HUB_ORIGIN}${ROOM_AUTHORITY_SET_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, online }),
      })
    );
    await response.body?.cancel();
  } catch {
    return;
  }
}

export async function queryOnlineRoomAuthorities(
  hub: RoomAuthorityHubNamespace,
  topics: readonly string[]
): Promise<readonly string[] | null> {
  if (topics.length === 0) return [];
  try {
    const response = await hubStub(hub).fetch(
      new Request(`${HUB_ORIGIN}${ROOM_AUTHORITY_QUERY_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topics }),
      })
    );
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const body: unknown = await response.json();
    if (!isRecord(body) || !Array.isArray(body['online'])) return null;
    return body['online'].filter(
      (topic): topic is string => typeof topic === 'string' && topic.length > 0
    );
  } catch {
    return null;
  }
}

export function createRoomAuthorityIndex(
  hub: RoomAuthorityHubNamespace | undefined
): RoomAuthorityIndex | undefined {
  if (hub === undefined) return undefined;
  return {
    queryOnline: (topics) => queryOnlineRoomAuthorities(hub, topics),
    markOffline: (topic) => reportRoomAuthority(hub, topic, false),
  };
}
