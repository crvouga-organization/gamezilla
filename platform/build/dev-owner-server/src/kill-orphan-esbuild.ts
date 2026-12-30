// @io-wall-ok process platform

import { attemptReporting } from './dev-owner-log';
import { currentOwnerRoot } from './dev-owner-paths';
import { type OwnedProcess, processSnapshot } from './dev-owner-process';

export type KillEsbuildServicesOptions = {
  readonly commandIncludes: string;
  readonly platform?: NodeJS.Platform;
};

function isEsbuildService(
  row: OwnedProcess,
  root: string,
  options: KillEsbuildServicesOptions
): boolean {
  if (row.pid <= 1 || row.pid === process.pid) return false;
  if (row.root !== null && row.root !== root) return false;
  if (!row.command.includes(options.commandIncludes)) return false;
  return row.command.includes('esbuild') && row.command.includes('--service');
}

function killService(row: OwnedProcess): void {
  process.stdout.write(
    `[gc] SIGKILL pid=${row.pid} boot=${row.boot ?? 'legacy'} ${row.command}\n`
  );
  attemptReporting(
    (line) => process.stdout.write(line),
    `SIGKILL pid=${row.pid}`,
    () => {
      process.kill(row.pid, 'SIGKILL');
    }
  );
}

function collect(
  options: KillEsbuildServicesOptions,
  orphanOnly: boolean
): void {
  const root = currentOwnerRoot(options.commandIncludes);
  for (const row of processSnapshot()) {
    if (!isEsbuildService(row, root, options)) continue;
    if (orphanOnly && row.ppid !== 1) continue;
    killService(row);
  }
}
function posixHost(options: KillEsbuildServicesOptions): boolean {
  return (options.platform ?? process.platform) !== 'win32';
}
export function killOrphanEsbuildServices(
  options: KillEsbuildServicesOptions
): void {
  if (posixHost(options)) collect(options, true);
}
export function killAllEsbuildServices(
  options: KillEsbuildServicesOptions
): void {
  if (posixHost(options)) collect(options, false);
}
