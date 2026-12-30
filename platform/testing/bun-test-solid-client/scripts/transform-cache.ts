// @io-wall-ok filesystem process environment
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { threadId } from 'node:worker_threads';
import { publishCacheFile } from '../src/cache-file';

const CACHE_DIR = join(
  import.meta.dirname,
  '../node_modules/.cache/bun-test-solid'
);
type Transform = (path: string, source: string) => string;

function cacheFooter(key: string, code: string): string {
  return `// bun-test-solid ${key} ${Bun.hash(code).toString(36)}`;
}

function readTransform(file: string, key: string): string | undefined {
  let entry: string;
  try {
    entry = readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
  const end = entry.lastIndexOf('\n');
  if (end < 0) return undefined;
  const code = entry.slice(0, end);
  return entry.slice(end + 1) === cacheFooter(key, code) ? code : undefined;
}

export function createTransformCache(
  transform: Transform,
  nodeEnv: string,
  inputs: readonly string[],
  dir = CACHE_DIR
): Transform {
  const salt = [
    ...inputs.map((path) => readFileSync(path, 'utf8')),
    nodeEnv,
    process.env['VITE_TEST_HOOKS'] ?? '',
  ].join('\0');
  return (path, source) => {
    const key = Bun.hash(`${salt}\0${path}\0${source}`).toString(36);
    const file = join(dir, `${key}.js`);
    const cached = readTransform(file, key);
    if (cached !== undefined) return cached;
    const code = transform(path, source);
    mkdirSync(dir, { recursive: true });
    publishCacheFile(
      { writeFileSync, renameSync, rmSync },
      file,
      `${file}.${process.pid}.${threadId}.tmp`,
      `${code}\n${cacheFooter(key, code)}`
    );
    return code;
  };
}
