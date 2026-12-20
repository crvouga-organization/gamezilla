// @io-wall-ok filesystem environment
import { afterAll } from 'bun:test';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';

declare const __coverage__: unknown;

const root = process.env['CRITICAL_ROOT'];
const output = process.env['CRITICAL_OUTPUT'];
if (!root || !output)
  throw new Error('Critical coverage requires a root and output');
const packages = new Set(process.env['CRITICAL_PACKAGES']?.split(','));
const dir = dirname(output);
function verifiedText(file: string, digest: unknown): string {
  if (typeof digest !== 'string' || !/^[0-9a-f]{64}$/.test(digest))
    throw new Error('Missing instrumented source digest for ' + file);
  const contents = readFileSync(file, 'utf8');
  if (createHash('sha256').update(contents).digest('hex') !== digest)
    throw new Error('Instrumented source changed during measurement ' + file);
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
afterAll(() => {
  if (typeof __coverage__ !== 'undefined')
    appendFileSync(output, JSON.stringify(__coverage__) + '\n');
});
