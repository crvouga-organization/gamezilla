// @io-wall-ok timers process
import { Database } from 'bun:sqlite';
import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { beginSupervisedBoot } from './dev-owner-boot';
import { gcDevOwner } from './dev-owner-gc';
import {
  bootReporter,
  ownerLog,
  type Report,
  resetBootLog,
  withBootLog,
} from './dev-owner-log';
import { ownerDir, prepareOwnerRoot } from './dev-owner-paths';
import {
  bootAttended,
  processSnapshot,
  sameProcess,
} from './dev-owner-process';
import { spawnOwned } from './dev-owner-spawn';
import { ownerBootRecords } from './dev-owner-state';

const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
const ORPHAN_POLL_MS = 1000;
const LEASE_RELEASE_POLL_MS = 100;
const LEASE_RELEASE_POLLS = 50;

function acquire(lease: Database): boolean {
  try {
    lease.run('BEGIN EXCLUSIVE');
    return true;
  } catch {
    return false;
  }
}

function heldByAbandonedBoot(root: string): boolean {
  const rows = processSnapshot();
  return ownerBootRecords(root).some(
    (boot) =>
      rows.some((row) => sameProcess(row, boot.supervisor)) &&
      !bootAttended(boot, rows)
  );
}

async function admit(root: string, report: Report): Promise<Database | null> {
  const lease = new Database(join(ownerDir(root), 'lease.sqlite'), {
    create: true,
  });
  if (acquire(lease)) return lease;
  if (heldByAbandonedBoot(root)) {
    report('[dev] Stopping the boot an earlier launch left behind.\n');
    await gcDevOwner(root, false, { report });
    for (let poll = 0; poll < LEASE_RELEASE_POLLS; poll += 1) {
      if (acquire(lease)) return lease;
      await Bun.sleep(LEASE_RELEASE_POLL_MS);
    }
  }
  lease.close();
  return null;
}

export type SuperviseOptions = {
  readonly env?: NodeJS.ProcessEnv;
  readonly logPath?: string;
  readonly appendLog?: boolean;
  readonly onReuse?: () => void;
};

function startChild(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  logPath: string | undefined
): ChildProcess {
  const cwd = process.cwd();
  if (logPath === undefined)
    return spawnOwned(command, args, { cwd, env, stdio: 'inherit' });
  return withBootLog(logPath, (log) =>
    spawnOwned(command, args, { cwd, env, stdio: ['ignore', log, log] })
  );
}

function awaitExit(child: ChildProcess): Promise<number> {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
}

function createBootStop(root: string, boot: string) {
  const report = ownerLog(root);
  const collect = (reason: string) => {
    report(`[dev] boot=${boot} stopping: ${reason}\n`);
    return gcDevOwner(root, true, { onlyBoot: boot, report });
  };
  let stopping: Promise<void> | undefined;
  return {
    stop: (reason: string): void => {
      stopping ??= collect(reason);
    },
    requested: () => stopping !== undefined,
    settle: (): Promise<void> => stopping ?? collect('command exited'),
  };
}

function watchLauncherParent(
  parent: number,
  stop: (reason: string) => void
): () => void {
  const timer = setInterval(() => {
    if (process.ppid === parent) return;
    clearInterval(timer);
    stop('launcher exited');
  }, ORPHAN_POLL_MS);
  return () => clearInterval(timer);
}

async function runBoot(
  root: string,
  command: string,
  args: readonly string[],
  { env: extraEnv = {}, logPath }: SuperviseOptions
): Promise<number> {
  const { boot, launcher, env, watchdog } = beginSupervisedBoot(root, extraEnv);
  const stopper = createBootStop(root, boot);
  for (const signal of STOP_SIGNALS) process.on(signal, stopper.stop);
  const parent = process.ppid;
  const launcherWatch =
    launcher?.pid === parent
      ? watchLauncherParent(parent, stopper.stop)
      : undefined;
  try {
    const code = await awaitExit(startChild(command, args, env, logPath));
    return stopper.requested() ? 0 : code;
  } finally {
    launcherWatch?.();
    try {
      await stopper.settle();
    } finally {
      watchdog.kill('SIGTERM');
      for (const signal of STOP_SIGNALS) process.off(signal, stopper.stop);
    }
  }
}

export async function superviseDev(
  checkout: string,
  command: string,
  args: readonly string[],
  options: SuperviseOptions = {}
): Promise<number> {
  const root = prepareOwnerRoot(checkout);
  const { logPath } = options;
  const report = bootReporter(logPath);
  const lease = await admit(root, report);
  if (!lease) {
    report('[dev] This checkout already has a live boot; reusing it.\n');
    options.onReuse?.();
    return 0;
  }
  try {
    if (logPath && !options.appendLog) resetBootLog(logPath);
    await gcDevOwner(root, false, { report });
    return await runBoot(root, command, args, options);
  } finally {
    lease.close();
  }
}
