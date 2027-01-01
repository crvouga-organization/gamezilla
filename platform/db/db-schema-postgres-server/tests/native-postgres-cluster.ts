// @io-wall-ok timers
import { expect } from 'bun:test';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { awaitConnections } from './await-connections';

const restores = ['missing-wal', 'replay', 'end-of-log'] as const;
const clusters = ['source', 'recovered', ...restores] as const;
export const RESTORE_POINT = 'before_rounds_deletion';

type TempFs = {
  mkdtempDisposableSync(prefix: string): { path: string; remove(): void };
};

function supportsDisposableTemp(fs: object): fs is TempFs {
  return (
    'mkdtempDisposableSync' in fs &&
    typeof fs.mkdtempDisposableSync === 'function'
  );
}

function stopCluster(cmd: Commands, dir: string) {
  const pid = join(dir, 'postmaster.pid');
  if (!fs.existsSync(pid)) return;
  try {
    cmd('pg_ctl', '-D', dir, '-w', '-t', '12', '-m', 'fast', 'stop');
  } catch (error) {
    if (fs.existsSync(pid))
      cmd('pg_ctl', '-D', dir, '-w', '-t', '5', '-m', 'immediate', 'stop');
    throw error;
  }
}

export async function withScratch(run: (root: string) => Promise<void>) {
  if (!supportsDisposableTemp(fs))
    throw new Error(
      'Native PostgreSQL drills require Bun with mkdtempDisposableSync support'
    );
  const scratch = fs.mkdtempDisposableSync('/tmp/pg-drill-');
  const cleanup = () => {
    for (const name of clusters) {
      const dir = join(scratch.path, name);
      if (fs.existsSync(join(dir, 'postmaster.pid')))
        stopCluster(commands(scratch.path), dir);
    }
    scratch.remove();
  };
  const interrupt = () => {
    try {
      cleanup();
    } finally {
      process.exit(130);
    }
  };
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  try {
    expect(fs.statSync(scratch.path).mode & 0o077).toBe(0);
    await run(scratch.path);
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
    cleanup();
  }
}

function commands(root: string) {
  const env = {
    PATH: process.env['PATH'],
    LD_LIBRARY_PATH: process.env['LD_LIBRARY_PATH'],
    HOME: root,
    PGUSER: 'drill',
    PGHOST: root,
    PGPORT: '5432',
    PGDATABASE: 'postgres',
    LC_ALL: 'C',
  };
  const bin = execFileSync('pg_config', ['--bindir'], {
    env,
    encoding: 'utf8',
    timeout: 5000,
  }).trim();
  return (name: string, ...args: string[]) =>
    execFileSync(join(bin, name), args, {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 20_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
}

export type Commands = ReturnType<typeof commands>;
export async function withCluster<T>(
  root: string,
  name: (typeof clusters)[number],
  body: (cmd: Commands) => Promise<T>
) {
  if (!/^\/tmp\/pg-drill-[A-Za-z0-9]+$/.test(root))
    throw new Error('Expected a private PostgreSQL scratch directory');
  const dir = join(root, name);
  const cmd = commands(root);
  if (name === 'source' || name === 'recovered')
    initialize(root, cmd, dir, name === 'source');
  else prepareRecovery(root, cmd, dir, name);
  try {
    cmd(
      'pg_ctl',
      '-D',
      dir,
      '-w',
      '-t',
      '12',
      '-l',
      join(root, name + '.log'),
      'start'
    );
    const settings = await awaitConnections(
      () =>
        cmd(
          'psql',
          '-X',
          '-A',
          '-t',
          '-w',
          '-v',
          'ON_ERROR_STOP=1',
          '-c',
          "SELECT current_setting('data_directory') WHERE inet_client_addr() IS NULL AND current_setting('listen_addresses') = ''"
        ),
      Bun.sleep
    );
    expect(settings.trim()).toBe(dir);
    return await body(cmd);
  } finally {
    stopCluster(cmd, dir);
  }
}

function initialize(
  root: string,
  cmd: Commands,
  dir: string,
  archive: boolean
) {
  cmd(
    'initdb',
    '--no-locale',
    '--encoding=UTF8',
    '--wal-segsize=1',
    '--auth-host=reject',
    '--auth-local=trust',
    '-U',
    'drill',
    '-D',
    dir
  );
  if (archive) fs.mkdirSync(join(root, 'archive'), { mode: 0o700 });
  fs.appendFileSync(
    join(dir, 'postgresql.conf'),
    [
      '',
      "listen_addresses = ''",
      "unix_socket_directories = '" + root + "'",
      'unix_socket_permissions = 0700',
      'port = 5432',
      archive ? 'archive_mode = on' : 'archive_mode = off',
      `archive_command = 'test ! -f ${root}/archive/%f && cp %p ${root}/archive/%f'`,
      "statement_timeout = '10s'",
      "idle_in_transaction_session_timeout = '15s'",
      "shared_preload_libraries = 'pg_stat_statements'",
      '',
    ].join('\n')
  );
}

function prepareRecovery(
  root: string,
  cmd: Commands,
  dir: string,
  name: (typeof restores)[number]
) {
  const base = join(root, 'base');
  const manifest = join(base, 'backup_manifest');
  const archive = name === 'missing-wal' ? 'incomplete-archive' : 'archive';
  fs.cpSync(base, dir, {
    filter: (path) => name !== 'missing-wal' || path !== manifest,
    recursive: true,
    force: false,
    errorOnExist: true,
  });
  fs.chmodSync(dir, 0o700);
  if (name === 'missing-wal') {
    const copy = join(dir, 'backup_manifest');
    expect(fs.existsSync(copy)).toBe(false);
    expect(() => cmd('pg_verifybackup', '--exit-on-error', dir)).toThrow(
      /backup_manifest/
    );
    fs.copyFileSync(manifest, copy);
  }
  cmd('pg_verifybackup', '--exit-on-error', dir);
  fs.appendFileSync(
    join(dir, 'postgresql.conf'),
    [
      '',
      'archive_mode = off',
      'hot_standby = off',
      `restore_command = 'cp ${root}/${archive}/%f %p'`,
      name === 'end-of-log' ? '' : `recovery_target_name = '${RESTORE_POINT}'`,
      "recovery_target_timeline = 'current'",
      "recovery_target_action = 'promote'",
      '',
    ].join('\n')
  );
  fs.writeFileSync(join(dir, 'recovery.signal'), '', { flag: 'wx' });
}
