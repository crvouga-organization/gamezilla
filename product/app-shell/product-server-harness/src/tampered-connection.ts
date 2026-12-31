import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { type Sql } from '@platform/sql-shared/sql';
import type { Parts } from './stage';
import { PRODUCTION_PARTS } from './stage';

type Row = Record<string, unknown>;
type Values = Sql<unknown>['values'];

export type Tampering = {
  readonly on: string;
  readonly fails?: string;
  readonly meanwhile?: () => void;
  readonly instead?: <T>(values: Values) => Sql<T>;
  readonly then?: (values: Values) => Sql<unknown>;
};

const textOf = ({ strings }: Sql<unknown>): string =>
  strings.join('?').replaceAll(/\s+/g, ' ').trim();

function answering(
  inner: SqlClient,
  tamperings: readonly Tampering[]
): SqlClient {
  const ask = async <T, A>(
    query: Sql<T>,
    send: (query: Sql<T>) => Promise<A>
  ): Promise<A> => {
    const text = textOf(query);
    const found = tamperings.find(({ on }) => text.includes(on));
    if (found === undefined) return send(query);
    const { fails, meanwhile, instead, then: followedBy } = found;
    if (fails !== undefined) throw new Error(fails);
    meanwhile?.();
    const answer = await send(instead?.<T>(query.values) ?? query);
    if (followedBy !== undefined) await inner.run(followedBy(query.values));
    return answer;
  };
  return {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (query) => inner.prepare(query),
    query: <T extends Row>(query: Sql<T>) =>
      ask(query, (asked) => inner.query(asked)),
    run: (query) => ask(query, (asked) => inner.run(asked)),
    transaction: (work, mode) => inner.transaction(work, mode),
  };
}

function tampered(
  inner: SqlClient,
  tamperings: readonly Tampering[]
): SqlClient {
  return {
    ...answering(inner, tamperings),
    transaction: (work, mode) =>
      inner.transaction((tx) => work(answering(tx, tamperings)), mode),
  };
}

export function withTampering(...tamperings: readonly Tampering[]): Parts {
  return {
    ...PRODUCTION_PARTS,
    connection: (client) => tampered(client, tamperings),
  };
}

export function withTamperingOnDevices(
  ...tamperings: readonly Tampering[]
): Parts {
  return {
    ...PRODUCTION_PARTS,
    onDevice: (client) => tampered(client, tamperings),
  };
}

export function withUnrolledTransactions(
  ...tamperings: readonly Tampering[]
): Parts {
  const unrolled: readonly Tampering[] = [
    ...tamperings,
    { on: 'SAVEPOINT', instead: <T>() => sql<T>`SELECT 1 AS kept` },
  ];
  return {
    ...PRODUCTION_PARTS,
    connection: (client) => {
      const wrapped = answering(client, unrolled);
      return {
        ...wrapped,
        transaction: (work) => work(wrapped),
      };
    },
  };
}

export const WITHOUT_TRANSACTIONS: Parts = {
  ...PRODUCTION_PARTS,
  connection: (client) => ({
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (query) => client.prepare(query),
    query: (query) => client.query(query),
    run: (query) => client.run(query),
    transaction: (work) => work(client),
  }),
};
