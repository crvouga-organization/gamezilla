import type {
  ProgramResult,
  ProjectedQuery,
  ProjectionResult,
  RunResult,
  TransactionProgram,
} from '@platform/sql-client-shared/interface';
import type { Value } from '@platform/sql-shared/sql';
import { isFullStorageError } from './sql-owner';

export type SqlWire = {
  readonly sql: string;
  readonly values: readonly Value[];
};

export type SerializedError = {
  readonly name: string;
  readonly message: string;
  readonly stack?: string;
  readonly code?: string;
  readonly wasUntouched?: boolean;
  readonly storageFull?: true;
};

const RPC_ERROR_LEADER_LOST = 'E_LEADER_LOST';
export const RPC_ERROR_TX_TIMEOUT = 'E_TX_TIMEOUT';
export const RPC_ERROR_TX_ABORTED = 'E_TX_ABORTED';
export const RPC_ERROR_TIMEOUT = 'E_TIMEOUT';

const DEFAULT_RPC_TIMEOUT_MS = 30_000;
export const CONNECT_HANDSHAKE_TIMEOUT_MS = 8_000;
export const CONNECT_HANDSHAKE_ATTEMPTS = 3;
export const TX_IDLE_TIMEOUT_MS = 10_000;
export const HEARTBEAT_INTERVAL_MS = 5_000;
export const HEARTBEAT_REAP_MS = 15_000;
export const OWNER_CLOSE_GRACE_MS = 5_000;
export const LAST_LETTERS_MS = 250;

export type RpcOp =
  | 'connect'
  | 'disconnect'
  | 'heartbeat'
  | 'query'
  | 'run'
  | 'beginTx'
  | 'txQuery'
  | 'txRun'
  | 'txProgram'
  | 'prepareProgram'
  | 'txRunBatch'
  | 'commitTx'
  | 'rollbackTx'
  | 'resetDatabase'
  | 'exportBytes'
  | 'importBytes'
  | 'becomeOwner'
  | 'releaseOwner';

export type ConnectResult = {
  readonly role: 'owner' | 'proxy';
};

type Goodbye = { readonly unsettled: readonly string[] };

export type DbChangedNotify = {
  readonly type: 'db-changed';
  readonly dbName: string;
  readonly txId?: string;
  readonly origin?: string;
  readonly goodbye?: Goodbye;
};

export type OwnerReady = {
  readonly type: 'owner-ready';
  readonly dbName: string;
  readonly owner: string;
};

export type OwnerLeft = {
  readonly type: 'owner-left';
  readonly dbName: string;
  readonly owner: string;
  readonly unsettled: readonly string[];
};

type OpPayloadMap = {
  connect: { readonly liveness?: string };
  disconnect: Partial<Goodbye>;
  heartbeat: Record<string, never>;
  query: SqlWire | ProjectedQuery;
  run: SqlWire;
  beginTx: { readonly priority?: 'foreground' | 'read' };
  txQuery: { readonly txId: string; readonly sql: SqlWire };
  txRun: { readonly txId: string; readonly sql: SqlWire };
  txProgram: { readonly txId: string; readonly program: TransactionProgram };
  prepareProgram: { readonly program: TransactionProgram };
  txRunBatch: {
    readonly txId: string;
    readonly statements: readonly SqlWire[];
  };
  commitTx: { readonly txId: string };
  rollbackTx: { readonly txId: string };
  resetDatabase: Record<string, never>;
  exportBytes: Record<string, never>;
  importBytes: { readonly bytes: Uint8Array };
  becomeOwner: Record<string, never>;
  releaseOwner: Record<string, never>;
};

export type BeginTxResult = {
  readonly txId: string;
  readonly supportsProgram?: true;
  readonly supportsRunBatch?: true;
};

type OpResultMap = {
  connect: ConnectResult;
  disconnect: null;
  heartbeat: null;
  query: ProjectionResult | readonly Record<string, unknown>[];
  run: RunResult;
  beginTx: BeginTxResult;
  txQuery: readonly Record<string, unknown>[];
  txRun: RunResult;
  txProgram: ProgramResult | null;
  prepareProgram: null;
  txRunBatch: null;
  commitTx: null;
  rollbackTx: null;
  resetDatabase: null;
  exportBytes: Uint8Array;
  importBytes: null;
  becomeOwner: null;
  releaseOwner: null;
};

export type RpcRequest<O extends RpcOp = RpcOp> = {
  readonly id: string;
  readonly dbName: string;
  readonly op: O;
  readonly payload: OpPayloadMap[O];
  readonly from?: string;
  readonly to?: string;
  readonly origin?: string;
  readonly liveness?: string;
};

export type RpcResponse<O extends RpcOp = RpcOp> = {
  readonly id: string;
  readonly from?: string;
} & (
  | { readonly ok: true; readonly result: OpResultMap[O] }
  | { readonly ok: false; readonly error: SerializedError }
);

export type OwnerChangedNotify = {
  readonly type: 'owner-changed';
  readonly dbName: string;
};

export type BrokerToTabMessage =
  | RpcRequest
  | RpcResponse
  | DbChangedNotify
  | OwnerChangedNotify;

export function serializeSql(query: {
  readonly sql: string;
  readonly values: readonly Value[];
}): SqlWire {
  return {
    sql: query.sql,
    values: [...query.values],
  };
}

function errorCode(error: Error): string | undefined {
  return 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;
}

export function withErrorCode<E extends Error>(error: E, code: string): E {
  return Object.assign(error, { code });
}

export function serializeError(error: unknown): SerializedError {
  if (error instanceof Error) {
    const code = errorCode(error);
    return {
      name: error.name || 'Error',
      message: error.message,
      ...(error.stack !== undefined ? { stack: error.stack } : {}),
      ...(code !== undefined ? { code } : {}),
      ...(wasUntouched(error) ? { wasUntouched: true } : {}),
      ...(isFullStorageError(error) ? { storageFull: true } : {}),
    };
  }
  return {
    name: 'Error',
    message: String(error),
  };
}

export function rehydrateError(serialized: SerializedError): Error {
  const error = new Error(serialized.message);
  error.name = serialized.name;
  if (serialized.storageFull) Object.assign(error, { storageFull: true });
  if (serialized.stack !== undefined) {
    error.stack = serialized.stack;
  }
  if (serialized.code !== undefined) {
    withErrorCode(error, serialized.code);
  }
  return serialized.wasUntouched === true ? untouched(error) : error;
}

export function unwrapRpcResponse(response: RpcResponse): unknown {
  if (response.ok) return response.result;
  throw rehydrateError(response.error);
}

export function isLeaderLostError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    errorCode(error) === RPC_ERROR_LEADER_LOST ||
    error.name === 'LeaderLostError'
  );
}

export function leaderLostError(message = 'Database owner lost'): Error {
  const error = new Error(message);
  error.name = 'LeaderLostError';
  return withErrorCode(error, RPC_ERROR_LEADER_LOST);
}

export function untouched(error: Error): Error {
  return Object.assign(error, { wasUntouched: true });
}

export function wasUntouched(error: unknown): boolean {
  return (
    error instanceof Error &&
    'wasUntouched' in error &&
    error.wasUntouched === true
  );
}

function rpcTimeoutError(op: string): Error {
  const error = new Error(`RPC timed out for op "${op}"`);
  error.name = 'RpcTimeoutError';
  return withErrorCode(error, RPC_ERROR_TIMEOUT);
}

export function isRpcTimeoutError(error: unknown): boolean {
  return error instanceof Error && errorCode(error) === RPC_ERROR_TIMEOUT;
}

export type PendingRpc = {
  resolve(value: unknown): void;
  readonly reject: (error: unknown) => void;
  readonly timerId: unknown;
};

export function createRpcIdFactory(prefix = 'rpc'): () => string {
  let n = 0;
  return () => `${prefix}_${++n}`;
}

export async function awaitRpcResponse<T>(args: {
  readonly id: string;
  readonly op: string;
  readonly pending: Map<string, PendingRpc>;
  readonly timers: {
    setTimeout: (fn: () => void, ms: number) => unknown;
    clearTimeout: (id: unknown) => void;
  };
  readonly timeoutMs?: number;
  readonly send: () => void;
}): Promise<T> {
  // Ask sooner: a begin is safe to retry before the transaction body starts.
  const timeoutMs =
    args.timeoutMs ??
    (args.op === 'beginTx'
      ? DEFAULT_RPC_TIMEOUT_MS / 2
      : DEFAULT_RPC_TIMEOUT_MS);
  return new Promise<T>((resolve, reject) => {
    const timerId = args.timers.setTimeout(() => {
      args.pending.delete(args.id);
      reject(rpcTimeoutError(args.op));
    }, timeoutMs);
    args.pending.set(args.id, { resolve, reject, timerId });
    try {
      args.send();
    } catch (error: unknown) {
      args.timers.clearTimeout(timerId);
      args.pending.delete(args.id);
      reject(error);
    }
  });
}

export function responseTxId(response: RpcResponse): string | undefined {
  if (!response.ok) return undefined;
  const { result } = response;
  if (
    typeof result !== 'object' ||
    result === null ||
    Array.isArray(result) ||
    !('txId' in result)
  ) {
    return undefined;
  }
  return typeof result.txId === 'string' ? result.txId : undefined;
}

export function settleRpcResponse(
  pending: Map<string, PendingRpc>,
  response: RpcResponse,
  timers: { clearTimeout: (id: unknown) => void }
): boolean {
  const entry = pending.get(response.id);
  if (entry === undefined) return false;
  pending.delete(response.id);
  timers.clearTimeout(entry.timerId);
  if (response.ok) {
    entry.resolve(response.result);
  } else {
    entry.reject(rehydrateError(response.error));
  }
  return true;
}
