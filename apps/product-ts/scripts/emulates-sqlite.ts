import { Database } from 'bun:sqlite';

import type { StripeServerOptions } from 'emulates/stripe/server';

export type EmulatesSqlite = NonNullable<StripeServerOptions['sqlite']>;

type BindParams = Parameters<ReturnType<EmulatesSqlite['prepare']>['all']>;

export function emulatesSqliteFile(path: string): EmulatesSqlite {
  const db = new Database(path, { create: true });
  return {
    exec: (source) => {
      db.exec(source);
    },
    prepare: (source) => {
      const statement = db.prepare(source);
      return {
        run: (...params) => statement.run(...params),
        all: <Row>(...params: BindParams) =>
          db.prepare<Row, BindParams>(source).all(...params),
        get: <Row>(...params: BindParams) =>
          db.prepare<Row, BindParams>(source).get(...params) ?? undefined,
      };
    },
    transaction: (fn) => db.transaction(fn)(),
  };
}
