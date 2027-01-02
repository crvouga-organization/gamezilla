import {
  copyPipelinedCommit,
  copySnapshotCompanion,
  type SqlClient,
} from './interface';

const LIMIT = 256;

export function createStatementCache<Connection extends object, Statement>(
  prepare: (connection: Connection, text: string) => Statement
): (connection: Connection, text: string) => Statement {
  const connections = new WeakMap<Connection, Map<string, Statement>>();
  return (connection, text) => {
    let statements = connections.get(connection);
    if (statements === undefined) {
      statements = new Map();
      connections.set(connection, statements);
    }
    const cached = statements.get(text);
    if (cached !== undefined) {
      statements.delete(text);
      statements.set(text, cached);
      return cached;
    }
    const statement = prepare(connection, text);
    if (statements.size >= LIMIT) {
      const oldest = statements.keys().next().value;
      if (oldest !== undefined) statements.delete(oldest);
    }
    statements.set(text, statement);
    return statement;
  };
}

const REQUEST_SCOPE_SYMBOL = Symbol.for(
  '@platform/sql-client-shared/request-read-scope'
);

export const RETRIES_CONFLICTS_SYMBOL = Symbol.for(
  '@platform/sql-client-shared/retries-conflicting-transactions'
);

const SKIP_ALL_NULL_ROWS_SYMBOL = Symbol.for(
  '@platform/sql-client-shared/skip-all-null-rows'
);

export function skipAllNullRows<T extends object>(query: T): T {
  Reflect.set(query, SKIP_ALL_NULL_ROWS_SYMBOL, true);
  return query;
}

export function shouldSkipAllNullRows(query: object): boolean {
  return Reflect.get(query, SKIP_ALL_NULL_ROWS_SYMBOL) === true;
}

class RequestReadScopeBox {
  readonly versions = new Map<string, number>();
}

export type RequestReadScope = RequestReadScopeBox;

export function createRequestReadScope(): RequestReadScope {
  return new RequestReadScopeBox();
}

export function attachRequestReadScope<T extends object>(
  target: T,
  scope: RequestReadScope = createRequestReadScope()
): T {
  Reflect.set(target, REQUEST_SCOPE_SYMBOL, scope);
  return target;
}

export function getRequestReadScope(
  source: object
): RequestReadScope | undefined {
  const value: unknown = Reflect.get(source, REQUEST_SCOPE_SYMBOL);
  return value instanceof RequestReadScopeBox ? value : undefined;
}

export function bumpRequestReadVersion(source: object, key: string): void {
  const scope = getRequestReadScope(source);
  if (scope === undefined) return;
  scope.versions.set(key, (scope.versions.get(key) ?? 0) + 1);
}

export function requestReadVersion(
  scope: RequestReadScope,
  key: string
): number {
  return scope.versions.get(key) ?? 0;
}

export function propagateRequestMeta<T extends object>(
  source: object,
  target: T
): T {
  const scope = getRequestReadScope(source);
  if (scope !== undefined) {
    Reflect.set(target, REQUEST_SCOPE_SYMBOL, scope);
  }
  if (
    'dbScope' in source &&
    source.dbScope !== undefined &&
    !('dbScope' in target)
  ) {
    Reflect.set(target, 'dbScope', source.dbScope);
  }
  if (Reflect.get(source, RETRIES_CONFLICTS_SYMBOL) === true) {
    Reflect.set(target, RETRIES_CONFLICTS_SYMBOL, true);
  }
  copySnapshotCompanion(source, target);
  copyPipelinedCommit(source, target);
  return target;
}

type RequestRow = Record<string, unknown>;

type SharedRowEntry = {
  readonly versionKey: string;
  readonly version: number;
  readonly promise: Promise<readonly RequestRow[]>;
};

const batchQueryNamesByScope = new WeakMap<
  RequestReadScope,
  ReadonlySet<string>
>();
const sharedRowsByScope = new WeakMap<
  RequestReadScope,
  Map<string, SharedRowEntry>
>();

export const requestReadSharing = {
  setBatchQueryNames(source: object, names: ReadonlySet<string>): void {
    const scope = getRequestReadScope(source);
    if (scope === undefined) return;
    batchQueryNamesByScope.set(scope, names);
  },
  getBatchQueryNames(source: object): ReadonlySet<string> | undefined {
    const scope = getRequestReadScope(source);
    return scope === undefined ? undefined : batchQueryNamesByScope.get(scope);
  },
  getRows(
    source: object,
    versionKey: string,
    slotKey: string
  ): Promise<readonly RequestRow[]> | undefined {
    const scope = getRequestReadScope(source);
    if (scope === undefined) return undefined;
    const entry = sharedRowsByScope.get(scope)?.get(slotKey);
    if (
      entry === undefined ||
      entry.versionKey !== versionKey ||
      entry.version !== requestReadVersion(scope, versionKey)
    ) {
      return undefined;
    }
    return entry.promise;
  },
  shareRows(
    source: object,
    versionKey: string,
    slotKey: string,
    load: () => Promise<readonly RequestRow[]>
  ): Promise<readonly RequestRow[]> {
    const scope = getRequestReadScope(source);
    if (scope === undefined) return load();
    let bucket = sharedRowsByScope.get(scope);
    if (bucket === undefined) {
      bucket = new Map();
      sharedRowsByScope.set(scope, bucket);
    }
    const version = requestReadVersion(scope, versionKey);
    const existing = bucket.get(slotKey);
    if (existing?.versionKey === versionKey && existing.version === version) {
      return existing.promise;
    }
    const activeBucket = bucket;
    const promise = load().catch((error: unknown) => {
      if (activeBucket.get(slotKey)?.promise === promise) {
        activeBucket.delete(slotKey);
      }
      throw error;
    });
    activeBucket.set(slotKey, { versionKey, version, promise });
    return promise;
  },
} as const;

export function withScopedRequestCache(
  db: SqlClient,
  scope: RequestReadScope = createRequestReadScope()
): SqlClient {
  const scoped: SqlClient = propagateRequestMeta(db, {
    ...('dbScope' in db && db.dbScope !== undefined
      ? { dbScope: db.dbScope }
      : {}),
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: (q) => db.query(q),
    run: (q) => db.run(q),
    prepare: (q) => db.prepare(q),
    transaction: (fn, mode) =>
      db.transaction((tx) => fn(attachRequestReadScope(tx, scope)), mode),
  });
  return attachRequestReadScope(scoped, scope);
}
