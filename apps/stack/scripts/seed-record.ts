// @io-wall-ok filesystem
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const RECORD_DIR = join(import.meta.dirname, '../.cache/randomized');

export function recordSeeds(name: string, record: unknown): void {
  const path = join(RECORD_DIR, `${name}.json`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
}

export function replaySeed(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const seed = Number(raw);
  if (!/^-?\d+$/.test(raw) || seed < -(2 ** 31) || seed >= 2 ** 31)
    throw new Error('Replay seed must be a signed 32-bit integer');
  return seed;
}
