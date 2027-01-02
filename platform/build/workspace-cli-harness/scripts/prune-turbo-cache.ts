// @io-wall-ok filesystem process

import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { removeTree } from '@platform/fs-server/remove-tree';
import { jsonField, jsonString } from './json-fields';

const ARCHIVE = /^([a-f0-9]+)(?:-meta|-manifest)?\.(?:tar\.zst|json)$/iu;
const TASK_HASH = /^[a-f0-9]+$/iu;

function hashesIn(summary: string): string[] {
  const tasks = jsonField(JSON.parse(readFileSync(summary, 'utf8')), 'tasks');
  if (!Array.isArray(tasks)) return [];
  return tasks.flatMap((task: unknown) => {
    const hash = jsonString(jsonField(task, 'hash'));
    return hash !== undefined && TASK_HASH.test(hash) ? [hash] : [];
  });
}

function wantedHashes(runs: string): ReadonlySet<string> {
  if (!existsSync(runs)) return new Set();
  return new Set(
    readdirSync(runs)
      .filter((name) => name.endsWith('.json'))
      .flatMap((name) => hashesIn(join(runs, name)))
  );
}

/**
 * Remove every saved task result the recorded Turbo runs did not ask for.
 * Without a recorded run nothing is known to be stale, so nothing is removed.
 */
export function pruneTurboCache(args: {
  readonly runs: string;
  readonly cache: string;
}): number {
  const wanted = wantedHashes(args.runs);
  if (wanted.size === 0 || !existsSync(args.cache)) return 0;
  const stale = readdirSync(args.cache).filter((name) => {
    const hash = ARCHIVE.exec(name)?.[1];
    return hash !== undefined && !wanted.has(hash);
  });
  for (const name of stale) rmSync(join(args.cache, name), { force: true });
  return stale.length;
}

if (import.meta.main) {
  const [runs, cache] = process.argv.slice(2);
  assert.ok(
    runs !== undefined && cache !== undefined,
    'Usage: prune-turbo-cache.ts <runs directory> <cache directory>'
  );
  const removed = pruneTurboCache({ runs, cache });
  removeTree(runs, { whenLocked: 'leave' });
  process.stdout.write(`${removed}\n`);
}
