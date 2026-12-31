// @io-wall-ok process
import { execFileSync } from 'node:child_process';
import { ownerEnvironments } from './dev-owner-environment';

export type OwnedProcess = {
  pid: number;
  ppid: number;
  pgid: number;
  identity: string;
  command: string;
  root: string | null;
  boot: string | null;
  cwd?: string;
};
export type OwnerBoot = {
  id: string;
  root: string;
  supervisor: OwnedProcess;
  launcher?: OwnedProcess | null;
  launchers?: OwnedProcess[];
};

function readPs(args: string[]): string {
  try {
    return execFileSync('ps', args, {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: 15000,
    });
  } catch {
    throw new Error('Ownership process snapshot failed; refusing cleanup');
  }
}
const psFields = 'pid=,ppid=,pgid=,stat=,lstart=,command=';
function parseRows(output: string): OwnedProcess[] {
  return output.split('\n').flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.{24})\s+(.*)$/.exec(
      line
    );
    if (!match || match[4]?.startsWith('Z')) return [];
    const raw = match[6] ?? '';
    return [
      {
        pid: Number(match[1]),
        ppid: Number(match[2]),
        pgid: Number(match[3]),
        identity: match[5] ?? '',
        command: raw,
        root: null,
        boot: null,
      },
    ];
  });
}
export function ownerProcess(pid: number): OwnedProcess | undefined {
  return parseRows(readPs(['-p', String(pid), '-o', psFields]))[0];
}
export function ownerParents(pid: number): OwnedProcess[] {
  const rows = parseRows(readPs(['axww', '-o', psFields]));
  const parents: OwnedProcess[] = [];
  let current = rows.find((row) => row.pid === pid);
  for (
    let step = 0;
    step < rows.length &&
    current &&
    current.pid > 1 &&
    !parents.some((row) => row.pid === current?.pid);
    step += 1
  ) {
    parents.push(current);
    current = rows.find((row) => row.pid === current?.ppid);
  }
  return parents;
}
export function processSnapshot(): OwnedProcess[] {
  const rows = parseRows(readPs(['axww', '-o', psFields]));
  const stamps = ownerEnvironments(
    rows.map((row) => row.pid).filter((pid) => pid > 1)
  );
  return rows.map((row) => {
    const stamp = stamps.get(row.pid);
    const cwd = stamp?.cwd;
    return {
      ...row,
      root: stamp?.root ?? null,
      boot: stamp?.boot ?? null,
      ...(cwd ? { cwd } : {}),
    };
  });
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function hasOwnedProcessIdentity(value: Record<string, unknown>): boolean {
  return (
    typeof value['pid'] === 'number' &&
    typeof value['ppid'] === 'number' &&
    typeof value['pgid'] === 'number' &&
    typeof value['identity'] === 'string' &&
    typeof value['command'] === 'string'
  );
}

function hasOwnedProcessLinks(value: Record<string, unknown>): boolean {
  return (
    isNullableString(value['root']) &&
    isNullableString(value['boot']) &&
    (value['cwd'] === undefined || typeof value['cwd'] === 'string')
  );
}

export function isOwnedProcess(value: unknown): value is OwnedProcess {
  return (
    isRecord(value) &&
    hasOwnedProcessIdentity(value) &&
    hasOwnedProcessLinks(value)
  );
}

export const sameProcess = (a: OwnedProcess, b: OwnedProcess) =>
  a.pid === b.pid && a.identity === b.identity;

export function bootAttended(boot: OwnerBoot, rows: OwnedProcess[]): boolean {
  const alive = (owner: OwnedProcess) =>
    rows.some((row) => sameProcess(row, owner));
  return (
    alive(boot.supervisor) &&
    (!boot.launcher || alive(boot.launcher)) &&
    (boot.launchers ?? []).every(alive)
  );
}
