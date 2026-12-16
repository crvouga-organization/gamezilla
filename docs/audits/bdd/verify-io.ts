// @io-wall-ok filesystem process
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

export const HERE = resolve(import.meta.dirname);
export const ROOT = resolve(HERE, '../../..');
export const EVIDENCE = join(HERE, 'evidence');
export const ANCHOR_REVISION = 'e83e29f4f097f8adfc2a796757cfeb17adecd615';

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

export function posixRel(base: string, target: string): string {
  return relative(base, target).replaceAll('\\', '/');
}

export function cell(row: Row, column: string): string {
  return row[column] ?? '';
}

export function walkFiles(rootDir: string): string[] {
  const out: string[] = [];
  const stack: string[] = [rootDir];
  const maxEntries = 100_000;
  for (let steps = 0; steps < maxEntries && stack.length > 0; steps += 1) {
    const dir = stack.pop();
    if (dir === undefined) break;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) out.push(full);
    }
  }
  check(stack.length === 0, `walkFiles exceeded ${String(maxEntries)} dirs`);
  return out;
}

export function readTsv(filePath: string, name: string): Row[] {
  const text = readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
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
      header.map((col, colIndex) => [col, fields[colIndex] ?? ''])
    );
  });
}

export function table(name: string): Row[] {
  return readTsv(join(EVIDENCE, `${name}.tsv`), name);
}

export function keyOf(row: Row, columns: readonly string[]): string {
  return JSON.stringify(columns.map((column) => row[column] ?? ''));
}

export function uniqueRows(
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
      walkFiles(join(ROOT, 'specs')).map((file) => [
        posixRel(ROOT, file),
        sha256(readFileSync(file)),
      ])
    );
  }
  return readGitSpecsHashes(ANCHOR_REVISION);
}

function readGitSpecsHashes(revision: string): Map<string, string> {
  const listed = spawnSync(
    'git',
    ['ls-tree', '-r', '--name-only', revision, 'specs'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  );
  check(listed.status === 0, `git ls-tree failed: ${listed.stderr}`);
  const paths = listed.stdout.split('\n').filter(Boolean);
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
): Map<string, string> {
  const out = new Map<string, string>();
  let offset = 0;
  for (const path of paths) {
    const nl = buf.indexOf(0x0a, offset);
    check(nl !== -1, `cat-file header missing for ${path}`);
    const header = buf.subarray(offset, nl).toString('utf8');
    const size = Number(header.split(' ')[2]);
    check(Number.isFinite(size), `invalid size for ${path}: ${header}`);
    const start = nl + 1;
    out.set(path, sha256(buf.subarray(start, start + size)));
    offset = start + size + 1;
  }
  return out;
}
