// @io-wall-ok filesystem
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';

export function apalacheJar(home: string | null): string | null {
  if (home === null) return null;
  const jar = join(home, 'lib', 'apalache.jar');
  return existsSync(jar) ? jar : null;
}

export function allocateTlcDirectory(workDir: string) {
  mkdirSync(workDir, { recursive: true });
  const path = mkdtempSync(join(workDir, 'check-'));
  return { path, dispose: () => removeTree(path, { whenLocked: 'leave' }) };
}

export function readSimulationTraces(dir: string): readonly string[] {
  return readdirSync(dir)
    .filter((name) => /^trace_\d+_\d+$/.test(name))
    .sort()
    .map((name) => readFileSync(join(dir, name), 'utf8'));
}
