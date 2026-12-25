export type QueryResultRow = Record<string, unknown>;

export type QueryResult<R extends QueryResultRow = QueryResultRow> = {
  rows?: R[] | null | undefined;
  fields?: readonly { name: string; dataTypeID: number }[];
  rowCount: number | null;
};

// biome-ignore lint/suspicious/noExplicitAny: mirrors node-postgres query overloads
export type PgQueryFn = (...args: any[]) => any;

export type PgTextQuery = (
  text: string,
  values?: unknown[]
) => Promise<QueryResult>;

export type PoolConnectCallback = (
  err: Error | undefined,
  client: PoolClient | undefined,
  done: PoolClient['release']
) => void;

export type PoolClient = {
  query: PgTextQuery;
  release: (err?: Error | boolean) => void;
};

export type Client = {
  query: PgTextQuery;
  connect: () => Promise<void>;
  end: () => Promise<void>;
  readonly pipeline?: boolean;
};

export type Pool = {
  query: PgTextQuery;
  connect: {
    (): Promise<PoolClient>;
    (callback: PoolConnectCallback): void;
  };
  end: () => Promise<void>;
  totalCount?: number;
};

export type ClientBase = Client;
