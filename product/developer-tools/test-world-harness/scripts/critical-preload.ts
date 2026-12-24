// @io-wall-ok filesystem environment
import { afterAll } from 'bun:test';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';

declare const __coverage__: unknown;

const root = process.env['CRITICAL_ROOT'];
const output = process.env['CRITICAL_OUTPUT'];
if (!root || !output)
  throw new Error('Critical coverage requires a root and output');
const packages = new Set(process.env['CRITICAL_PACKAGES']?.split(','));
const dir = dirname(output);
const verifiedCache = new Map<string, string>();
function verifiedText(file: string, digest: unknown): string {
  if (typeof digest !== 'string' || !/^[0-9a-f]{64}$/.test(digest))
    throw new Error('Missing instrumented source digest for ' + file);
  const cacheKey = file + '\0' + digest;
  const cached = verifiedCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const contents = readFileSync(file, 'utf8');
  if (createHash('sha256').update(contents).digest('hex') !== digest)
    throw new Error('Instrumented source changed during measurement ' + file);
  verifiedCache.set(cacheKey, contents);
  return contents;
}
const index: unknown = JSON.parse(
  verifiedText(join(dir, 'index.json'), process.env['CRITICAL_MANIFEST'])
);
function instrumented(key: string): string {
  if (!index || typeof index !== 'object' || !Object.hasOwn(index, key))
    throw new Error('Missing coverage input ' + key);
  const id: unknown = Reflect.get(index, key);
  if (typeof id !== 'string') throw new Error('Invalid coverage input ' + key);
  return verifiedText(join(dir, id), id);
}
Bun.plugin({
  name: 'critical-coverage',
  setup(build) {
    build.onLoad({ filter: /\/src\/.*\.[cm]?tsx?$/ }, ({ path }) => {
      const file = slashPath(relative(root, path));
      if (!packages.has(file.split('/src/')[0] ?? '')) return;
      return {
        contents: instrumented(file),
        loader: path.endsWith('.tsx') ? 'tsx' : 'ts',
      };
    });
  },
});
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function takeCounts(map: Record<string, unknown>): {
  readonly copy: Record<string, number>;
  readonly anyHit: boolean;
} {
  const copy: Record<string, number> = {};
  let anyHit = false;
  for (const [id, count] of Object.entries(map)) {
    if (typeof count !== 'number') continue;
    copy[id] = count;
    if (count > 0) {
      anyHit = true;
      map[id] = 0;
    }
  }
  return { copy, anyHit };
}

function takeBranches(map: Record<string, unknown>): {
  readonly copy: Record<string, number[]>;
  readonly anyHit: boolean;
} {
  const copy: Record<string, number[]> = {};
  let anyHit = false;
  for (const [id, list] of Object.entries(map)) {
    if (!Array.isArray(list)) continue;
    const nums = list.map((v) => (typeof v === 'number' ? v : 0));
    copy[id] = nums;
    for (let i = 0; i < nums.length; i++) {
      if ((nums[i] ?? 0) > 0) {
        anyHit = true;
        list[i] = 0;
      }
    }
  }
  return { copy, anyHit };
}

function takeDelta(coverage: unknown): Record<string, unknown> {
  if (!isRecord(coverage)) return {};
  const delta: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(coverage)) {
    if (
      !isRecord(entry) ||
      !isRecord(entry['s']) ||
      !isRecord(entry['f']) ||
      !isRecord(entry['b'])
    )
      continue;
    const s = takeCounts(entry['s']);
    const f = takeCounts(entry['f']);
    const b = takeBranches(entry['b']);
    if (s.anyHit || f.anyHit || b.anyHit)
      delta[key] = { ...entry, s: s.copy, f: f.copy, b: b.copy };
  }
  return delta;
}

afterAll(() => {
  if (typeof __coverage__ === 'undefined') return;
  const delta = takeDelta(__coverage__);
  if (Object.keys(delta).length > 0)
    appendFileSync(output, JSON.stringify(delta) + '\n');
});
