// @io-wall-ok filesystem process
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  readRegistry,
  workspaceMoves,
} from '../../../platform/build/workspace-cli-harness/reorg/registry';
import {
  contextSpecPath,
  productSpecFile,
  specTreeFiles,
} from '../../../platform/spec-languages/conformance-server/src/spec-locations';
import {
  contextSpecAt,
  productSpecFileAt,
} from '../../../platform/spec-languages/conformance-shared/src/spec-paths';

export const HERE = resolve(import.meta.dirname);
export const ROOT = resolve(HERE, '../../..');
export const EVIDENCE = join(HERE, 'evidence');
const ANCHOR_REVISION = 'e83e29f4f097f8adfc2a796757cfeb17adecd615';

export type Row = Readonly<Record<string, string>>;

export function check(condition: unknown, note: unknown): asserts condition {
  if (!condition) throw new Error(String(note));
}

export function writeLine(...parts: readonly unknown[]): void {
  const formatted = parts.map((part) =>
    typeof part === 'string' ? part : JSON.stringify(part)
  );
  process.stdout.write(`${formatted.join(' ')}\n`);
}

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function cell(row: Row, column: string): string {
  return row[column] ?? '';
}

function readTsv(filePath: string, name: string): Row[] {
  return parseTsv(readFileSync(filePath, 'utf8'), name);
}

function parseTsv(input: string, name: string): Row[] {
  const text = input.replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  check(lines.length > 0, `${name}: empty TSV`);
  const header = (lines[0] ?? '').split('\t');
  return lines.slice(1).map((line, index) => {
    const fields = line.split('\t');
    check(
      fields.length === header.length,
      `${name}: line ${String(index + 2)}`
    );
    return Object.fromEntries(
      header.map((col, colIndex) => {
        const field = fields[colIndex] ?? '';
        const emptyFinding =
          (col === 'findings' || col === 'finding') && field === '""';
        return [col, emptyFinding ? '' : field];
      })
    );
  });
}

export function table(name: string): Row[] {
  return readTsv(join(EVIDENCE, `${name}.tsv`), name);
}

export function keyOf(row: Row, columns: readonly string[]): string {
  return JSON.stringify(columns.map((column) => row[column] ?? ''));
}

function uniqueRows(
  rows: readonly Row[],
  name: string,
  columns: readonly string[]
): Map<string, Row> {
  const map = new Map<string, Row>();
  for (const row of rows) {
    const k = keyOf(row, columns);
    check(!map.has(k), `${name}: duplicate ${k}`);
    map.set(k, row);
  }
  return map;
}

export function unique(name: string, ...columns: string[]): Map<string, Row> {
  return uniqueRows(table(name), name, columns);
}

export function repairRows(
  name: string,
  ...columns: string[]
): Map<string, Row> {
  return uniqueRows(readTsv(join(HERE, `${name}.tsv`), name), name, columns);
}

export function tally(name: string, column: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of table(name)) {
    const value = row[column] ?? '';
    counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
}

export function sameSet(
  a: ReadonlySet<string>,
  b: ReadonlySet<string>
): boolean {
  if (a.size !== b.size) return false;
  for (const item of a) if (!b.has(item)) return false;
  return true;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseJsonArray(raw: string | undefined): readonly unknown[] {
  const parsed: unknown = JSON.parse(raw ?? '[]');
  check(Array.isArray(parsed), `expected JSON array: ${raw ?? ''}`);
  return parsed;
}

export function parseStringArray(raw: string | undefined): readonly string[] {
  return parseJsonArray(raw).map((item) => String(item));
}

export function readPhysicalHashes(workingTree: boolean): Map<string, string> {
  if (workingTree) {
    return new Map(
      specTreeFiles(ROOT).map((path) => [
        path,
        sha256(readFileSync(join(ROOT, path))),
      ])
    );
  }
  const files = gitFiles(ANCHOR_REVISION, ['specs']);
  return new Map(
    [...files].map(([path, source]) => [currentPath(path), sha256(source)])
  );
}

const RENAMED_CONTEXTS: Readonly<Record<string, string>> = {
  'chess-board': 'chess',
  'db-indexes': 'db',
  games: 'play',
  runtime: 'app-shell',
};

function currentPath(anchorPath: string): string {
  const name = productSpecFileAt(anchorPath);
  if (name !== null) return productSpecFile(ROOT, name);
  const spec = contextSpecAt(anchorPath);
  if (spec === null) return anchorPath;
  const folded = spec.context === 'chess-board';
  const file =
    folded && spec.file === 'ubiquitous-language.yml'
      ? `board-${spec.file}`
      : spec.file;
  return contextSpecPath(
    ROOT,
    RENAMED_CONTEXTS[spec.context] ?? spec.context,
    file
  );
}

function gitFiles(
  revision: string,
  roots: readonly string[],
  include: (path: string) => boolean = () => true
): Map<string, Buffer> {
  const listed = spawnSync(
    'git',
    ['ls-tree', '-r', '--name-only', revision, '--', ...roots],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  );
  check(listed.status === 0, `git ls-tree failed: ${listed.stderr}`);
  const paths = listed.stdout.split('\n').filter(Boolean).filter(include);
  const input = paths.map((p) => `${revision}:${p}\n`).join('');
  const batch = spawnSync('git', ['cat-file', '--batch'], {
    cwd: ROOT,
    input,
    maxBuffer: 128 * 1024 * 1024,
  });
  check(batch.status === 0, 'git cat-file --batch failed');
  return parseCatFileBatch(paths, batch.stdout);
}

function parseCatFileBatch(
  paths: readonly string[],
  buf: Buffer
): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let offset = 0;
  for (const path of paths) {
    const nl = buf.indexOf(0x0a, offset);
    check(nl !== -1, `cat-file header missing for ${path}`);
    const header = buf.subarray(offset, nl).toString('utf8');
    const size = Number(header.split(' ')[2]);
    check(Number.isFinite(size), `invalid size for ${path}: ${header}`);
    const start = nl + 1;
    check(
      start + size < buf.length && buf[start + size] === 10,
      `truncated blob for ${path}`
    );
    out.set(path, buf.subarray(start, start + size));
    offset = start + size + 1;
  }
  return out;
}

const REPAIR_REVISION = '54742586f92b6f05334621e19e151c50b801bf08';

function archivedPackageNames(): Map<string, string> {
  const registry = readRegistry(
    join(ROOT, 'platform/build/workspace-cli-harness/reorg/registry.json')
  );
  return new Map(workspaceMoves(registry).map(({ from, to }) => [from, to]));
}

export function repairSnapshot() {
  const specs = new Map<string, Buffer>();
  const manifests = new Map<string, Buffer>();
  const names = archivedPackageNames();
  const files = gitFiles(
    REPAIR_REVISION,
    ['specs', 'apps', 'pkgs', 'libs'],
    (path) =>
      path.startsWith('specs/') || /^[^/]+\/[^/]+\/package\.json$/.test(path)
  );
  for (const [path, source] of files) {
    if (path.startsWith('specs/')) {
      specs.set(currentPath(path), source);
    } else {
      const owner = path.slice(0, -'/package.json'.length);
      manifests.set(names.get(owner) ?? owner, source);
    }
  }
  return { specs, manifests };
}
