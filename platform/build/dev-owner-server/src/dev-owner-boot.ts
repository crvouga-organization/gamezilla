// @io-wall-ok environment process
import { join } from 'node:path';
import { inheritedOwnerBoot } from './dev-owner-paths';
import {
  isOwnedProcess,
  type OwnedProcess,
  type OwnerBoot,
  ownerParents,
  ownerProcess,
} from './dev-owner-process';
import { spawnOwned } from './dev-owner-spawn';
import { writeOwnerRecord } from './dev-owner-state';

function parseLauncher(text: string | undefined): OwnedProcess | null {
  if (!text) return null;
  const value: unknown = JSON.parse(text);
  if (value === null || isOwnedProcess(value)) return value;
  throw new Error('DEV_OWNER_LAUNCHER is not an owned process stamp');
}

function parseLaunchers(text: string | undefined): OwnedProcess[] {
  const value: unknown = JSON.parse(text ?? '[]');
  if (Array.isArray(value) && value.every(isOwnedProcess)) return value;
  throw new Error('DEV_OWNER_LAUNCHERS is not a list of owned process stamps');
}

function bootEnvironment(
  root: string,
  boot: string,
  extraEnv: NodeJS.ProcessEnv
): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...extraEnv,
    DEV_OWNER_ROOT: root,
    DEV_OWNER_BOOT: boot,
  };
}

function beginBoot(record: OwnerBoot, extraEnv: NodeJS.ProcessEnv) {
  const { id: boot, root } = record;
  writeOwnerRecord(root, `boot-${boot}.json`, record);
  const env = bootEnvironment(root, boot, extraEnv);
  const watchdog = spawnOwned(
    process.execPath,
    [join(import.meta.dirname, 'dev-owner-watch.ts')],
    { cwd: root, env, stdio: 'inherit' }
  );

  return { boot, env, watchdog };
}

function identifySupervisor(): OwnedProcess {
  const supervisor = ownerProcess(process.pid);
  if (!supervisor) throw new Error('Cannot identify supervisor');
  return supervisor;
}

function supervisorId(supervisor: OwnedProcess): string {
  return `${supervisor.pid}-${supervisor.identity.replace(/[^a-zA-Z0-9]/g, '')}`;
}

export function beginRun(root: string, inherited: string | undefined) {
  const supervisor = identifySupervisor();
  return beginBoot(
    {
      id: inherited ?? `run-${supervisorId(supervisor)}`,
      root,
      supervisor,
      launchers: ownerParents(supervisor.pid),
    },
    {}
  );
}

export function beginSupervisedBoot(root: string, extraEnv: NodeJS.ProcessEnv) {
  const supervisor = identifySupervisor();
  const launcher = parseLauncher(process.env['DEV_OWNER_LAUNCHER']);
  const started = beginBoot(
    {
      id: inheritedOwnerBoot(root) ?? supervisorId(supervisor),
      root,
      supervisor,
      launcher,
      launchers: parseLaunchers(process.env['DEV_OWNER_LAUNCHERS']),
    },
    extraEnv
  );
  return { ...started, launcher };
}
