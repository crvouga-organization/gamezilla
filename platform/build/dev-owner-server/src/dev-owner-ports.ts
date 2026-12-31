// @io-wall-ok filesystem process environment
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ownerDir, writeOwnerRecord } from './dev-owner-state';

function isPortList(value: unknown): value is number[] {
  return (
    Array.isArray(value) && value.every((port) => typeof port === 'number')
  );
}

function readPortList(root: string): number[] {
  try {
    const value: unknown = JSON.parse(
      readFileSync(join(ownerDir(root), 'ports.json'), 'utf8')
    );
    return isPortList(value) ? value : [];
  } catch {
    return [];
  }
}

function enabledOwnerRoot(): string | undefined {
  const root = process.env['DEV_OWNER_ROOT'];
  return root && process.env['DEV_OWNER_PORTS'] === '1' ? root : undefined;
}

function isUsablePort(port: unknown): port is number {
  return (
    typeof port === 'number' &&
    Number.isInteger(port) &&
    port >= 1 &&
    port <= 65535
  );
}

function createOwnerPortCursor() {
  const indexes = new Map<string, number>();
  const indexFor = (root: string): number => indexes.get(root) ?? 0;
  return {
    next(): number {
      const root = enabledOwnerRoot();
      if (root === undefined) return 0;
      const port = readPortList(root)[indexFor(root)];
      return isUsablePort(port) ? port : 0;
    },
    record(port: number): void {
      const root = enabledOwnerRoot();
      if (root === undefined) return;
      const index = indexFor(root);
      const ports = readPortList(root);
      ports[index] = port;
      indexes.set(root, index + 1);
      writeOwnerRecord(root, 'ports.json', ports);
      writeOwnerRecord(root, `listen-${port}.json`, {
        port,
        pid: process.pid,
        root,
        boot: process.env['DEV_OWNER_BOOT'],
      });
    },
  };
}

const ownerPortCursor = createOwnerPortCursor();

export function nextOwnerPort(): number {
  return ownerPortCursor.next();
}

export function recordOwnerPort(port: number): void {
  ownerPortCursor.record(port);
}
