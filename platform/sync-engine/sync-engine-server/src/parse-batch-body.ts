import { assert } from '@platform/assert-shared/singleton';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import {
  MAX_MUTATIONS_BATCH,
  MAX_QUERY_BATCH,
  MAX_QUERY_BODY_BYTES,
} from '@platform/sync-engine-shared/v2';

export type QueryBatchItem = {
  readonly name: string;
  readonly params: unknown;
  readonly supportsRetryableErrors?: boolean;
  readonly lastHash?: string;
  readonly stamp?: string;
  readonly bookmark?: string;
  readonly checkpoint?: string;
  readonly version?: number;
  readonly period?: string;
};

export type QueryBatchBody = {
  readonly queries: readonly QueryBatchItem[];
};

type MutationBatchItem = {
  readonly id: string;
  readonly name: string;
  readonly args: string;
  readonly clientId: string;
  readonly queueId?: string;
  readonly seq: number;
  readonly createdAt: string;
  readonly originTraceparent: string | null;
  readonly correlation?: {
    readonly sessionId: string;
    readonly buildSha: string;
  };
};

export type MutationsBatchBody = {
  readonly mutations: readonly MutationBatchItem[];
};

type Optional<T> =
  | { readonly ok: true; readonly value: T | undefined }
  | { readonly ok: false };

type QueryOptionals = {
  readonly lastHash?: string;
  readonly stamp?: string;
  readonly bookmark?: string;
  readonly checkpoint?: string;
  readonly version?: number;
  readonly period?: string;
};

type Correlation = {
  readonly sessionId: string;
  readonly buildSha: string;
};

type MutationBase = Omit<MutationBatchItem, 'correlation' | 'queueId'>;

const TOKEN_MAX_LENGTH = 128;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1;
}

function isToken(value: unknown): value is string {
  return isNonEmptyString(value) && value.length <= TOKEN_MAX_LENGTH;
}

function isSequence(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isTraceparent(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function optionalString(value: unknown): Optional<string> {
  if (value === undefined) return { ok: true, value: undefined };
  if (typeof value === 'string') return { ok: true, value };
  return { ok: false };
}

function optionalVersion(value: unknown): Optional<number> {
  if (value === undefined) return { ok: true, value: undefined };
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1) {
    return { ok: true, value };
  }
  return { ok: false };
}

const TEXT_OPTIONALS = [
  'lastHash',
  'stamp',
  'bookmark',
  'checkpoint',
  'period',
] as const;

function parseQueryOptionals(
  value: Record<string, unknown>
): QueryOptionals | null {
  const version = optionalVersion(value['version']);
  if (!version.ok) return null;
  const texts: Partial<Record<(typeof TEXT_OPTIONALS)[number], string>> = {};
  for (const key of TEXT_OPTIONALS) {
    const text = optionalString(value[key]);
    if (!text.ok) return null;
    if (text.value !== undefined) texts[key] = text.value;
  }
  return {
    ...texts,
    ...(version.value === undefined ? {} : { version: version.value }),
  };
}

function parseQueryItem(value: unknown): QueryBatchItem | null {
  if (!isPlainObject(value)) return null;
  const name = value['name'];
  if (!isNonEmptyString(name)) return null;
  const optionals = parseQueryOptionals(value);
  if (optionals === null) return null;
  return {
    name,
    ...(value['supportsRetryableErrors'] === true
      ? { supportsRetryableErrors: true }
      : {}),
    params: value['params'] === undefined ? {} : value['params'],
    ...optionals,
  };
}

export function parseQueryBatchBody(value: unknown): QueryBatchBody | null {
  if (!isPlainObject(value)) return null;
  if ('queries' in value && 'lookups' in value) return null;
  const queries = 'lookups' in value ? value['lookups'] : value['queries'];
  if (
    !Array.isArray(queries) ||
    queries.length < 1 ||
    queries.length > MAX_QUERY_BATCH
  ) {
    return null;
  }
  const items: QueryBatchItem[] = [];
  for (const q of queries) {
    const item = parseQueryItem(q);
    if (item === null) return null;
    items.push(item);
  }
  return { queries: items };
}

async function readBoundedText(
  request: Request,
  maxBytes: number
): Promise<string | null> {
  assert.positiveInteger(
    maxBytes,
    'readBoundedText: maxBytes must be a positive integer'
  );
  const body = request.body;
  if (body === null) return null;
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (let reads = 0; reads <= maxBytes; reads += 1) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return null;
  assert.inRange(
    total,
    1,
    maxBytes,
    'readBoundedText: accumulated bytes must stay within maxBytes'
  );
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

const parsedQueryBatchCache = new WeakMap<Request, QueryBatchBody>();

export function takeParsedQueryBatch(
  request: Request
): QueryBatchBody | undefined {
  const cached = parsedQueryBatchCache.get(request);
  if (cached !== undefined) parsedQueryBatchCache.delete(request);
  return cached;
}

async function readQueryBatchBody(
  request: Request
): Promise<QueryBatchBody | null> {
  const contentLength = request.headers.get('content-length');
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (!(declared > 0 && declared <= MAX_QUERY_BODY_BYTES)) return null;
    const body: unknown = await request
      .clone()
      .json()
      .catch(() => null);
    return parseQueryBatchBody(body);
  }
  const text = await readBoundedText(request.clone(), MAX_QUERY_BODY_BYTES);
  if (text === null) return null;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  return parseQueryBatchBody(body);
}

export async function queryBatchSize(
  request: Request
): Promise<number | undefined> {
  const parsed = await readQueryBatchBody(request);
  if (parsed === null) return undefined;
  parsedQueryBatchCache.set(request, parsed);
  return parsed.queries.length;
}

function optionalToken(value: unknown): Optional<string> {
  if (value === undefined) return { ok: true, value: undefined };
  return isToken(value) ? { ok: true, value } : { ok: false };
}

function parseCorrelation(value: unknown): Correlation | null {
  if (!isPlainObject(value)) return null;
  const sessionId = value['sessionId'];
  const buildSha = value['buildSha'];
  if (!isToken(sessionId) || !isToken(buildSha)) {
    return null;
  }
  return { sessionId, buildSha };
}

function optionalCorrelation(value: unknown): Optional<Correlation> {
  if (value === undefined) return { ok: true, value: undefined };
  const correlation = parseCorrelation(value);
  return correlation === null
    ? { ok: false }
    : { ok: true, value: correlation };
}

function parseMutationBase(
  value: Record<string, unknown>
): MutationBase | null {
  const id = value['id'];
  const name = value['name'];
  const args = value['args'];
  const clientId = value['clientId'];
  const seq = value['seq'];
  const createdAt = value['createdAt'];
  const originTraceparent = value['originTraceparent'];
  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(name) ||
    typeof args !== 'string' ||
    !isNonEmptyString(clientId) ||
    !isSequence(seq) ||
    !isNonEmptyString(createdAt) ||
    !Number.isFinite(Date.parse(createdAt)) ||
    !isTraceparent(originTraceparent)
  ) {
    return null;
  }
  return { id, name, args, clientId, seq, createdAt, originTraceparent };
}

function parseMutationItem(value: unknown): MutationBatchItem | null {
  if (!isPlainObject(value)) return null;
  const base = parseMutationBase(value);
  const correlation = optionalCorrelation(value['correlation']);
  const queueId = optionalToken(value['queueId']);
  if (base === null || !correlation.ok || !queueId.ok) return null;
  return {
    ...base,
    ...(queueId.value === undefined ? {} : { queueId: queueId.value }),
    ...(correlation.value === undefined
      ? {}
      : { correlation: correlation.value }),
  };
}

export function parseMutationsBatchBody(
  value: unknown
): MutationsBatchBody | null {
  if (!isPlainObject(value)) return null;
  if ('mutations' in value && 'commands' in value) return null;
  const mutations =
    'commands' in value ? value['commands'] : value['mutations'];
  if (!Array.isArray(mutations)) return null;
  if (mutations.length > MAX_MUTATIONS_BATCH) return null;
  const items: MutationBatchItem[] = [];
  for (const m of mutations) {
    const item = parseMutationItem(m);
    if (item === null) return null;
    items.push(item);
  }
  return { mutations: items };
}

export function isWithdrawal(
  batch: MutationsBatchBody,
  registry: MutationRegistry
) {
  const [row] = batch.mutations;
  if (
    !row ||
    batch.mutations.length !== 1 ||
    row.queueId !== row.id ||
    row.seq !== 1
  )
    return false;
  if (!Object.hasOwn(registry, row.name)) return false;
  const mutation = registry[row.name];
  return (
    mutation?.execution !== 'server' &&
    mutation?.withdrawal === true &&
    mutation.requiresOnline === true &&
    mutation.pendingUx === 'pending'
  );
}
