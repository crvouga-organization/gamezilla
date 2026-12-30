// @io-wall-ok filesystem environment
import { chmodSync, mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

export function ownerRoot(checkout: string): string {
  return realpathSync(checkout);
}

export function currentOwnerRoot(fallback: string): string {
  return process.env['DEV_OWNER_ROOT'] ?? ownerRoot(fallback);
}

export function inheritedOwnerBoot(root: string): string | undefined {
  if (process.env['DEV_OWNER_ROOT'] !== root) return undefined;
  return process.env['DEV_OWNER_BOOT'] || undefined;
}

export function prepareOwnerRoot(checkout: string): string {
  const root = ownerRoot(checkout);
  mkdirSync(ownerDir(root), { recursive: true });
  return root;
}

export const ownerDir = (root: string) =>
  join(ownerRoot(root), '.cache/dev-owner');

export function ensureDevOwnerGate(gate: string): void {
  chmodSync(gate, 0o755);
}
