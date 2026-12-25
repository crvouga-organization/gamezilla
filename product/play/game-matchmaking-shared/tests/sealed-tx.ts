import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@platform/sql-client-shared/statement-cache';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { bindSaveWaveSeal } from '@platform/sync-engine-shared/predicted-write';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';

export function sealedTx(db: SqlClient, env: MutationEnv) {
  const state = { sealed: false };
  const open = <T>(work: () => Promise<T>): Promise<T> =>
    state.sealed
      ? Promise.reject(new Error('The save was already committed.'))
      : work();
  const raw: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (query) => db.prepare(query),
    query: (query) => open(() => db.query(query)),
    run: (query) => open(() => db.run(query)),
    transaction: (work) => open(() => work(raw)),
  };
  const scoped = attachRequestReadScope(propagateRequestMeta(db, raw));
  bindSaveWaveSeal(scoped, () => {
    state.sealed = true;
  });
  return { tx: wrapMutationDb(scoped, env).tx, sealed: () => state.sealed };
}
