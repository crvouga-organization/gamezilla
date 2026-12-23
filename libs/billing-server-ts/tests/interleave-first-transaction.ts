import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';

export function interleaveFirstTransaction(
  db: SqlClient,
  beforeFirst: () => Promise<void>
): { readonly db: SqlClient; readonly fired: () => boolean } {
  let fired = false;
  const proxied = new Proxy(db, {
    get(target, key) {
      if (key === 'transaction')
        return async <T>(body: (tx: SqlClient) => Promise<T>) => {
          if (!fired) {
            fired = true;
            await beforeFirst();
          }
          return db.transaction(body);
        };
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function'
        ? (...args: unknown[]): unknown => Reflect.apply(value, target, args)
        : value;
    },
  });
  return { db: proxied, fired: () => fired };
}
