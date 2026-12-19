import type { Client } from '@pkgs/sql-client-postgres-shared-ts/pg-types';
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

export function createPgClientSession(connection: PgClientConnection): Client {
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
    query: (...args: Parameters<Client['query']>) => {
      if (failure !== undefined) {
        const callback = args.at(-1);
        if (typeof callback === 'function') {
          queueMicrotask(() => callback(failure, undefined));
          return undefined;
        }
        return Promise.reject(failure);
      }
      return Reflect.apply(connection.query, connection, args);
    },
    async end() {
      await connection.end().catch((error: unknown) => {
        throw failure ?? error;
      });
      if (failure !== undefined) throw failure;
    },
  };
}
