export const SQLITE_WORKER_FLAGS = ['opfs-disable', 'opfs-wl-disable'] as const;

export const SQLITE_WORKER_API_CONFIG = {
  disable: {
    vfs: {
      opfs: true,
      'opfs-wl': true,
    },
  },
} as const;

declare const __SQLITE_WORKER_PATH__: string | undefined;

const SQLITE_WORKER_PATH =
  typeof __SQLITE_WORKER_PATH__ === 'string'
    ? __SQLITE_WORKER_PATH__
    : '/sql-workers/sqlite-worker.js';

export const SQLITE_WORKER_URL = `${SQLITE_WORKER_PATH}?${SQLITE_WORKER_FLAGS.join('&')}`;

export function sqliteProgramUrl(name: string): string {
  if (typeof name !== 'string' || !/^program-[A-Za-z0-9_-]+\.js$/.test(name))
    throw new Error('Invalid SQLite program name');
  return '/sql-workers/programs/' + name;
}
