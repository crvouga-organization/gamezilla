import { SQLITE_WORKER_FLAGS } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-url';

export const SQLITE_WORKER_URL_PARAMS = new RegExp(
  `^(${SQLITE_WORKER_FLAGS.join('|')})$`
);
