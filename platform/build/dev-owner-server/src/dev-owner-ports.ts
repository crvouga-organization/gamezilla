// @io-wall-ok process environment
import { ownerDir } from './dev-owner-paths';
import { readOwnerRecord, writeOwnerRecord } from './dev-owner-state';

function isPort(port: unknown): port is number {
  return (
    typeof port === 'number' &&
    Number.isInteger(port) &&
    port > 0 &&
    port <= 65535
  );
}

function isPortList(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(isPort);
}

function readPortList(root: string): number[] {
  return readOwnerRecord(ownerDir(root), 'ports.json', isPortList) ?? [];
}

function enabledOwnerRoot(): string | undefined {
  const root = process.env['DEV_OWNER_ROOT'];
  return root && process.env['DEV_OWNER_PORTS'] === '1' ? root : undefined;
}

const nextIndex = new Map<string, number>();

export function nextOwnerPort(): number {
  const root = enabledOwnerRoot();
  if (root === undefined) return 0;
  return readPortList(root)[nextIndex.get(root) ?? 0] ?? 0;
}

export function recordOwnerPort(port: number): void {
  const root = enabledOwnerRoot();
  if (root === undefined) return;
  if (!isPort(port))
    throw new RangeError('Owner port must be an integer between 1 and 65535');
  const ports = readPortList(root);
  const index = nextIndex.get(root) ?? 0;
  ports[index] = port;
  writeOwnerRecord(root, 'ports.json', ports);
  writeOwnerRecord(root, `listen-${port}.json`, {
    port,
    pid: process.pid,
    root,
    boot: process.env['DEV_OWNER_BOOT'],
  });
  nextIndex.set(root, index + 1);
}
