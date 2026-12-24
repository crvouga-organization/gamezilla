#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { listFiles, repositoryRoot } from './repository';
import { extractFromOpenSlo, extractFromWrangler } from './stored-name-config';
import { extractFromTypeScript } from './stored-name-source';
import { sortedNames } from './stored-name-values';

export function isSourceTsFile(relPath: string): boolean {
  if (
    !/\.tsx?$/.test(relPath) ||
    relPath.endsWith('.d.ts') ||
    relPath.includes('node_modules/')
  ) {
    return false;
  }
  if (
    /(?:^|\/)(?:tests|fixtures|fixtures-[^/]+|holdouts|reorg)\//.test(relPath)
  )
    return false;
  return !/\.(?:test|spec|fixture|stories|example)\.tsx?$/.test(relPath);
}

function storedNamesIn(root: string, path: string): readonly string[] {
  const read = () => readFileSync(join(root, path), 'utf8');
  if (isSourceTsFile(path)) return extractFromTypeScript(read(), path);
  if (/(?:^|\/)wrangler\.(?:toml|jsonc)$/.test(path))
    return extractFromWrangler(read(), path);
  return /\.openslo\.ya?ml$/.test(path) ? extractFromOpenSlo(read()) : [];
}

export function collectStoredNames(root: string): readonly string[] {
  return sortedNames(
    listFiles(root)
      .filter((path) => existsSync(join(root, path)))
      .flatMap((path) => storedNamesIn(root, path))
  );
}

function main(): void {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { out: { type: 'string' }, root: { type: 'string' } },
    strict: true,
  });
  const names = collectStoredNames(
    values.root ? resolve(values.root) : repositoryRoot(process.cwd())
  );
  const body = names.map((name) => `${name}\n`).join('');
  if (values.out === undefined) {
    process.stdout.write(body);
    return;
  }
  const file = resolve(values.out);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
  process.stderr.write(
    `wrote ${String(names.length)} stored names to ${values.out}\n`
  );
}

if (import.meta.main) main();
