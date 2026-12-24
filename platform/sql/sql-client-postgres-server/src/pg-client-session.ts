import type { Client } from '@platform/sql-client-postgres-shared/pg-types';
import { adaptPgQuery } from '@platform/sql-client-postgres-shared/query-adapter';
import {
  type CoalescedWriteStream,
  coalesceSocketWrites,
} from './coalesce-socket-writes';

export type PgClientConnection = Omit<Client, 'connect'> & {
  readonly connect: () => Promise<unknown>;
  readonly on: (event: 'error', listener: (error: Error) => void) => unknown;
  readonly connection?: {
    readonly stream: CoalescedWriteStream;
  };
};

type ArrayQuery = (config: {
  text: string;
  rowMode: 'array';
  queryMode?: 'extended';
}) => Promise<{
  fields: readonly { name: string }[];
  rows: readonly (readonly unknown[])[];
}>;

export function createPgClientSession(
  connection: PgClientConnection,
  runArray?: ArrayQuery
) {
  const stream = connection.connection?.stream;
  if (stream !== undefined) coalesceSocketWrites(stream);
  let failure: Error | undefined;
  connection.on('error', (error) => {
    failure ??= error;
  });
  return {
    ...(connection.pipeline === undefined
      ? {}
      : { pipeline: connection.pipeline }),
    async connect() {
      await connection.connect();
    },
    query: adaptPgQuery((text, values) => {
      if (failure !== undefined) return Promise.reject(failure);
      return connection.query(text, values);
    }),
    async queryArray(config: Parameters<ArrayQuery>[0]) {
      if (failure !== undefined) throw failure;
      if (!runArray)
        throw new Error('Postgres driver lacks array query support');
      return runArray(config);
    },
    async end() {
      await connection.end().catch((error: unknown) => {
        throw failure ?? error;
      });
      if (failure !== undefined) throw failure;
    },
  };
}
