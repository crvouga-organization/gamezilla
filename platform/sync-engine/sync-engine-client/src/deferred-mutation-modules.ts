import { deferredModule } from '@platform/async-shared/deferred';

export const LOCAL_WRITE_CAPTURE = deferredModule(
  () => import('@platform/sync-engine-shared/write-capture')
);
export const AST_MUTATION_SQL = deferredModule(
  () => import('@platform/sync-engine-shared/wrap-mutation-db')
);
