import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';

type Row = Record<string, unknown>;

type Values = Sql<unknown>['values'];

export type Tampering = {
  readonly on: string;
  readonly skip?: boolean;
  readonly instead?: (values: Values) => Sql<unknown>;
  readonly then?: (values: Values) => Sql<unknown>;
  readonly rows?: <T extends Row>(
    rows: T[],
    ask: (query: Sql<T>) => Promise<T[]>
  ) => Promise<T[]> | T[];
};

function tamperedStatements(
  inner: SqlClient,
  tamperings: readonly Tampering[]
): SqlClient {
  const matching = ({ strings }: Sql<unknown>): Tampering | undefined => {
    const text = strings.join('?').replaceAll(/\s+/g, ' ').trim();
    return tamperings.find(({ on }) => text.includes(on));
  };
  return {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (query) => inner.prepare(query),
    query: async <T extends Row>(query: Sql<T>): Promise<T[]> => {
      const tampering = matching(query);
      if (tampering?.skip === true) return [];
      const rows = await inner.query(query);
      const after = tampering?.then?.(query.values);
      if (after !== undefined) await inner.run(after);
      return (
        (await tampering?.rows?.(rows, (other) => inner.query(other))) ?? rows
      );
    },
    run: async (query) => {
      const tampering = matching(query);
      if (tampering?.skip === true) return { changes: 1, lastInsertRowid: 0 };
      const result = await inner.run(
        tampering?.instead?.(query.values) ?? query
      );
      const after = tampering?.then?.(query.values);
      if (after !== undefined) await inner.run(after);
      return result;
    },
    transaction: (work, mode) => inner.transaction(work, mode),
  };
}

export function tampered(
  inner: SqlClient,
  tamperings: readonly Tampering[]
): SqlClient {
  return {
    ...tamperedStatements(inner, tamperings),
    transaction: (work, mode) =>
      inner.transaction((tx) => work(tamperedStatements(tx, tamperings)), mode),
  };
}

export function withoutTransactions(inner: SqlClient): SqlClient {
  return {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (query) => inner.prepare(query),
    query: (query) => inner.query(query),
    run: (query) => inner.run(query),
    transaction: (work) => work(inner),
  };
}
