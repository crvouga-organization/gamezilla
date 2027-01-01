import type {
  QueryRequestItem,
  QueryResponse,
} from '@platform/sync-engine-shared/v2';

type EntitySnapshot = Extract<QueryResponse, { tables: unknown }>;
export type EntityTables = EntitySnapshot['tables'];

type PackedTables = {
  readonly bytes: Blob;
  readonly rowCount: number;
  readonly tableCount: number;
};

export type MergeTables = EntityTables | PackedTables;
export type SyncQueryResponse =
  | QueryResponse
  | (Omit<EntitySnapshot, 'tables'> & { readonly tables: PackedTables });

export type PostQueries = (
  requests: readonly QueryRequestItem[]
) => Promise<readonly SyncQueryResponse[]>;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function isPackedTables(value: unknown): value is PackedTables {
  if (!record(value)) return false;
  const { bytes, rowCount, tableCount } = value;
  return (
    typeof Blob !== 'undefined' &&
    bytes instanceof Blob &&
    count(rowCount) &&
    count(tableCount)
  );
}

function validStamp(value: Record<string, unknown>): boolean {
  return value['stamp'] === undefined || typeof value['stamp'] === 'string';
}

function validResult(value: unknown): boolean {
  if (!record(value) || !('value' in value)) return false;
  const { sources, sourceAsOf, period } = value;
  return (
    Array.isArray(sources) &&
    sources.every((source) => typeof source === 'string') &&
    (sourceAsOf === null || typeof sourceAsOf === 'string') &&
    (period === null || typeof period === 'string')
  );
}

function validPosition(value: unknown): boolean {
  return (
    value === undefined ||
    (record(value) &&
      typeof value['topic'] === 'string' &&
      typeof value['number'] === 'string' &&
      /^[0-9]+$/.test(value['number']))
  );
}

function validSnapshot(value: Record<string, unknown>): boolean {
  const { checkpoint, hash, tables } = value;
  if (typeof checkpoint !== 'string' || typeof hash !== 'string') return false;
  if ('result' in value)
    return !('tables' in value) && validResult(value['result']);
  return (
    validStamp(value) &&
    validPosition(value['snapshotPosition']) &&
    record(tables) &&
    Object.values(tables).every(
      (rows) => Array.isArray(rows) && rows.every(record)
    )
  );
}

function isQueryResponse(value: unknown): value is QueryResponse {
  if (!record(value)) return false;
  switch (value['status']) {
    case 'denied':
      return true;
    case 'not_modified':
      return validStamp(value);
    case 'unsupported':
      return count(value['supportedVersion']);
    case 'retry_later':
      return typeof value['code'] === 'string' && count(value['retryAfterMs']);
    case 'ok':
      return validSnapshot(value);
    default:
      return false;
  }
}

function isClientResponse(value: unknown): value is SyncQueryResponse {
  return (
    isQueryResponse(value) ||
    (record(value) &&
      value['status'] === 'ok' &&
      typeof value['checkpoint'] === 'string' &&
      typeof value['hash'] === 'string' &&
      validStamp(value) &&
      !('result' in value) &&
      validPosition(value['snapshotPosition']) &&
      isPackedTables(value['tables']))
  );
}

function validateBatch<T>(
  responses: unknown,
  expectedLength: number,
  valid: (value: unknown) => value is T
): readonly T[] {
  if (!Array.isArray(responses)) {
    throw new Error(
      `query batch response not array: ${typeof responses} for ${expectedLength} requests`
    );
  }
  if (responses.length !== expectedLength) {
    throw new Error(
      `query batch response length mismatch: ${responses.length} responses for ${expectedLength} requests`
    );
  }
  if (!responses.every(valid)) {
    throw new Error(
      'query batch response has an entry with no known status or invalid snapshot'
    );
  }
  return responses;
}

export function validateWireQueryBatch(
  responses: unknown,
  expectedLength: number
) {
  return validateBatch(responses, expectedLength, isQueryResponse);
}

export function validateClientQueryBatch(
  responses: unknown,
  expectedLength: number
) {
  return validateBatch(responses, expectedLength, isClientResponse);
}

export function extractResponses(body: unknown): unknown {
  return record(body) ? body['responses'] : undefined;
}

export function tableCounts(tables: EntityTables) {
  const lists = Object.values(tables);
  return {
    rowCount: lists.reduce((sum, rows) => sum + rows.length, 0),
    tableCount: lists.length,
  };
}

export function packQueryBatch(
  responses: readonly QueryResponse[],
  bytes: Blob
): readonly SyncQueryResponse[] {
  return responses.map((response) => {
    if (response.status !== 'ok' || !('tables' in response)) return response;
    const { status, checkpoint, hash, stamp, bookmark, tables } = response;
    const payload =
      responses.length === 1
        ? bytes
        : new Blob([JSON.stringify({ responses: [response] })]);
    return {
      status,
      checkpoint,
      hash,
      ...(stamp === undefined ? {} : { stamp }),
      ...(response.snapshotPosition === undefined
        ? {}
        : { snapshotPosition: response.snapshotPosition }),
      ...(bookmark === undefined ? {} : { bookmark }),
      tables: { bytes: payload, ...tableCounts(tables) },
    };
  });
}

export async function unpackTables(
  packed: PackedTables,
  expected: Pick<EntitySnapshot, 'hash' | 'checkpoint'>
): Promise<EntityTables> {
  const body: unknown = JSON.parse(
    new TextDecoder().decode(await packed.bytes.arrayBuffer())
  );
  const [response] = validateWireQueryBatch(extractResponses(body), 1);
  if (
    response?.status !== 'ok' ||
    !('tables' in response) ||
    response.checkpoint !== expected.checkpoint ||
    response.hash !== expected.hash
  )
    throw new Error('Mismatched entity snapshot');
  const { rowCount, tableCount } = tableCounts(response.tables);
  if (rowCount !== packed.rowCount || tableCount !== packed.tableCount)
    throw new Error('Mismatched entity counts');
  return response.tables;
}
