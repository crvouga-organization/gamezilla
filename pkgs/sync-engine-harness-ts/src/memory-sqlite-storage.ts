import { Database, type SQLQueryBindings } from 'bun:sqlite';

export function openMemorySqliteStorage() {
  const db = new Database(':memory:');
  return {
    close: () => db.close(),
    storage: {
      exec: (text: string) => db.run(text),
      transaction: <T>(work: () => T): T => db.transaction(work)(),
      prepare: (text: string) => ({
        run: (...args: SQLQueryBindings[]) => db.query(text).run(...args),
        all: <T>(...args: SQLQueryBindings[]) =>
          db.query<T, SQLQueryBindings[]>(text).all(...args),
        get: <T>(...args: SQLQueryBindings[]) =>
          db.query<T, SQLQueryBindings[]>(text).get(...args) ?? undefined,
      }),
    },
  };
}
