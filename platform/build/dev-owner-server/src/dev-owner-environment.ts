// @io-wall-ok filesystem platform
import { readFileSync, readlinkSync } from 'node:fs';
import { probeMacOwners } from './dev-owner-mac';

type OwnerStamp = {
  root: string;
  boot: string | null;
  cwd: string | null;
};

function macStamps(pids: number[]): Map<number, OwnerStamp> {
  const stamps = new Map<number, OwnerStamp>();
  for (const line of probeMacOwners(pids).trim().split('\n')) {
    const [pid, root, boot, cwd] = line.split('\t');
    if (root)
      stamps.set(Number(pid), { root, boot: boot || null, cwd: cwd || null });
  }
  return stamps;
}

function procStamp(pid: number): OwnerStamp | undefined {
  try {
    const env = readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0');
    const root = env
      .find((entry) => entry.startsWith('DEV_OWNER_ROOT='))
      ?.slice(15);
    const boot = env
      .find((entry) => entry.startsWith('DEV_OWNER_BOOT='))
      ?.slice(15);
    if (!root) return undefined;
    return {
      root,
      boot: boot ?? null,
      cwd: readlinkSync(`/proc/${pid}/cwd`),
    };
  } catch {
    return undefined;
  }
}

function procStamps(pids: number[]): Map<number, OwnerStamp> {
  const stamps = new Map<number, OwnerStamp>();
  for (const pid of pids) {
    const stamp = procStamp(pid);
    if (stamp) stamps.set(pid, stamp);
  }
  return stamps;
}

export function ownerEnvironments(pids: number[]): Map<number, OwnerStamp> {
  if (!pids.length) return new Map();
  return process.platform === 'darwin' ? macStamps(pids) : procStamps(pids);
}
