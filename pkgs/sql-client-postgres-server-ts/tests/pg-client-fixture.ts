import { EventEmitter } from 'node:events';
import { createPgClientSession } from '@pkgs/sql-client-postgres-server-ts/pg-client-session';

export function openConnection() {
  const events = new EventEmitter();
  let queries = 0;
  let ended = false;
  const connection = {
    on: (event: 'error', listener: (error: Error) => void) =>
      events.on(event, listener),
    connect: () => Promise.resolve(undefined),
    query: () => {
      queries += 1;
      return Promise.resolve({ rows: [{ value: 1 }], rowCount: 1 });
    },
    end: () =>
      new Promise<void>((resolve) => {
        ended = true;

        resolve();
      }),
  };
  return {
    session: createPgClientSession(connection),
    fail: (error: Error) => events.emit('error', error),
    queries: () => queries,
    ended: () => ended,
  };
}
