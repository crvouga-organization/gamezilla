import { EventEmitter } from 'node:events';
import { createPgClientSession } from '@platform/sql-client-postgres-server/pg-client-session';

export function openConnection() {
  const events = new EventEmitter();
  let queries = 0;
  let ended = false;
  const connection = {
    on: (event: 'error', listener: (error: Error) => void) =>
      events.on(event, listener),
    connect: async () => undefined,
    query: async () => {
      queries += 1;
      return { rows: [{ value: 1 }], rowCount: 1 };
    },
    end: async () => {
      ended = true;
    },
  };
  return {
    session: createPgClientSession(connection),
    fail: (error: Error) => events.emit('error', error),
    queries: () => queries,
    ended: () => ended,
  };
}
