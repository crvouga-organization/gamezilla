// @io-wall-ok filesystem process
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';

function macProbe(): string {
  const source = join(import.meta.dirname, 'dev-owner-probe.c');
  const dir = join(findWorkspaceRoot(import.meta.dirname), '.cache/dev-owner');
  const binary = join(dir, 'probe-darwin');
  mkdirSync(dir, { recursive: true });
  if (
    !existsSync(binary) ||
    statSync(binary).mtimeMs < statSync(source).mtimeMs
  ) {
    const temporary = `${binary}.${process.pid}`;
    execFileSync('cc', ['-O2', '-Wall', '-Werror', source, '-o', temporary], {
      stdio: ['ignore', 'ignore', 'pipe'],
      timeout: 30000,
    });
    renameSync(temporary, binary);
  }
  return binary;
}

export function probeMacOwners(pids: number[]): string {
  try {
    return execFileSync(macProbe(), pids.map(String), {
      encoding: 'utf8',
      timeout: 15000,
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch {
    throw new Error('Ownership stamp probe failed; refusing cleanup');
  }
}
