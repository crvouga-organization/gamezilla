export const ROOM_AUTHORITY_INDEX_TOPIC = '__room-authority-index';
export const ROOM_AUTHORITY_INDEX_PATH = '/room-authority-index';

export type AuthorityIndexNamespace = {
  idFromName(name: string): object;
  get(id: object): { fetch(request: Request): Promise<Response> };
};

export type AuthorityIndexQueryRequest = {
  readonly operation: 'query';
  readonly topics: readonly string[];
};

export type AuthorityIndexSetRequest = {
  readonly operation: 'set';
  readonly topic: string;
  readonly online: boolean;
};

export type AuthorityIndexSeedRequest = {
  readonly operation: 'seed';
  readonly active: readonly string[];
};

export type AuthorityIndexRequest =
  | AuthorityIndexQueryRequest
  | AuthorityIndexSetRequest
  | AuthorityIndexSeedRequest;

export type AuthorityIndexQueryResponse = {
  readonly initialized: boolean;
  readonly active: readonly string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === 'string')
  );
}

export function parseAuthorityIndexRequest(
  value: unknown
): AuthorityIndexRequest | null {
  if (!isRecord(value)) return null;
  const op = value['operation'];
  if (op === 'query') {
    const topics = value['topics'];
    return isStringArray(topics) ? { operation: 'query', topics } : null;
  }
  if (op === 'set') {
    const topic = value['topic'];
    const online = value['online'];
    return typeof topic === 'string' &&
      topic.length > 0 &&
      typeof online === 'boolean'
      ? { operation: 'set', topic, online }
      : null;
  }
  if (op === 'seed') {
    const active = value['active'];
    return isStringArray(active) ? { operation: 'seed', active } : null;
  }
  return null;
}

export function parseAuthorityIndexQueryResponse(
  value: unknown
): AuthorityIndexQueryResponse | null {
  if (!isRecord(value)) return null;
  const initialized = value['initialized'];
  const active = value['active'];
  if (typeof initialized !== 'boolean' || !isStringArray(active)) return null;
  return { initialized, active };
}

export function authorityIndexRequest(body: AuthorityIndexRequest): Request {
  return new Request(`https://room-service${ROOM_AUTHORITY_INDEX_PATH}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
