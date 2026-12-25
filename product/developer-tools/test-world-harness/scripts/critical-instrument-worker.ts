// @io-wall-ok filesystem process
import { createHash } from 'node:crypto';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, relative } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';
import {
  createCoverageMap,
  type FileCoverageData,
} from 'istanbul-lib-coverage';
import { criticalInstrumenter } from './critical-instrumenter';

type WorkerEntry = {
  readonly key: string;
  readonly id: string;
  readonly hash: string;
  readonly coverage: FileCoverageData;
};

type InstrumentResult = {
  readonly map: ReturnType<typeof createCoverageMap>;
  readonly hashes: Map<string, string>;
  readonly digest: string;
};

function fingerprint(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFileCoverageData(value: unknown): value is FileCoverageData {
  return (
    isObjectRecord(value) &&
    typeof value['path'] === 'string' &&
    isObjectRecord(value['statementMap']) &&
    isObjectRecord(value['fnMap']) &&
    isObjectRecord(value['branchMap']) &&
    isObjectRecord(value['s']) &&
    isObjectRecord(value['f']) &&
    isObjectRecord(value['b'])
  );
}

function parseEntry(value: unknown): WorkerEntry {
  if (
    !isObjectRecord(value) ||
    typeof value['key'] !== 'string' ||
    typeof value['id'] !== 'string' ||
    typeof value['hash'] !== 'string' ||
    !isFileCoverageData(value['coverage'])
  )
    throw new Error('Invalid instrumentation worker entry');
  return {
    key: value['key'],
    id: value['id'],
    hash: value['hash'],
    coverage: value['coverage'],
  };
}

function writeUnique(path: string, contents: string): void {
  try {
    writeFileSync(path, contents, { flag: 'wx' });
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      error.code === 'EEXIST' &&
      readFileSync(path, 'utf8') === contents
    )
      return;
    throw error;
  }
}

function instrumentBatch(
  paths: readonly string[],
  root: string,
  dir: string
): WorkerEntry[] {
  const instrumenter = criticalInstrumenter();
  const entries: WorkerEntry[] = [];
  for (const path of paths) {
    const code = readFileSync(path, 'utf8');
    if (/istanbul\s+ignore/i.test(code))
      throw new Error('Coverage suppression in ' + path);
    const key = slashPath(relative(root, path));
    const contents = instrumenter.instrumentSync(code, key);
    const id = fingerprint(contents);
    const hash = /\bvar hash = "([a-f0-9]{40})"/.exec(contents)?.[1];
    if (!hash) throw new Error('Missing instrumentation hash ' + key);
    writeUnique(join(dir, id), contents);
    entries.push({ key, id, hash, coverage: instrumenter.lastFileCoverage() });
  }
  return entries;
}

function parseWorkerInput(raw: string): {
  readonly root: string;
  readonly dir: string;
  readonly paths: readonly string[];
} {
  const parsed: unknown = JSON.parse(raw);
  if (
    !isObjectRecord(parsed) ||
    typeof parsed['root'] !== 'string' ||
    typeof parsed['dir'] !== 'string' ||
    !Array.isArray(parsed['paths']) ||
    !parsed['paths'].every((p): p is string => typeof p === 'string')
  )
    throw new Error('Invalid instrumentation worker input');
  return { root: parsed['root'], dir: parsed['dir'], paths: parsed['paths'] };
}

function runWorkerCli(): void {
  const inputPath = process.argv[2];
  const outputPath = process.argv[3];
  if (!inputPath || !outputPath)
    throw new Error('Missing instrumentation worker paths');
  const { root, dir, paths } = parseWorkerInput(
    readFileSync(inputPath, 'utf8')
  );
  const entries = instrumentBatch(paths, root, dir);
  writeFileSync(outputPath, JSON.stringify(entries), { flag: 'wx' });
}

async function spawnBatchWorker(
  paths: readonly string[],
  root: string,
  dir: string,
  index: number
): Promise<readonly WorkerEntry[]> {
  const inputPath = join(dir, `instrument-in-${String(index)}.json`);
  const outputPath = join(dir, `instrument-out-${String(index)}.json`);
  writeFileSync(inputPath, JSON.stringify({ root, dir, paths }), {
    flag: 'wx',
  });
  const proc = Bun.spawn(
    [process.execPath, import.meta.filename, inputPath, outputPath],
    { cwd: root, stdout: 'ignore', stderr: 'pipe' }
  );
  const [status, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stderr).text(),
  ]);
  unlinkSync(inputPath);
  if (status !== 0)
    throw new Error('Instrumentation worker failed: ' + stderr.slice(-2000));
  const raw: unknown = JSON.parse(readFileSync(outputPath, 'utf8'));
  unlinkSync(outputPath);
  if (!Array.isArray(raw))
    throw new Error('Invalid instrumentation worker output');
  return raw.map(parseEntry);
}

function assembleResult(
  entries: readonly WorkerEntry[],
  dir: string
): InstrumentResult {
  const index: Record<string, string> = {};
  const hashes = new Map<string, string>();
  const map = createCoverageMap();
  for (const entry of entries) {
    map.addFileCoverage(entry.coverage);
    index[entry.key] = entry.id;
    hashes.set(entry.key, entry.hash);
  }
  const manifest = JSON.stringify(index);
  writeFileSync(join(dir, 'index.json'), manifest, { flag: 'wx' });
  return { map, hashes, digest: fingerprint(manifest) };
}

export function buildInitialMapSync(
  sources: ReadonlyMap<string, readonly string[]>,
  root: string,
  dir: string
): InstrumentResult {
  return assembleResult(
    instrumentBatch([...sources.values()].flat(), root, dir),
    dir
  );
}

export async function buildInitialMap(
  sources: ReadonlyMap<string, readonly string[]>,
  root: string,
  dir: string
): Promise<InstrumentResult> {
  const allPaths = [...sources.values()].flat();
  const workerCount =
    allPaths.length < 64 ? 1 : Math.max(1, Math.min(4, availableParallelism()));
  if (workerCount === 1) return buildInitialMapSync(sources, root, dir);
  const chunks: string[][] = Array.from({ length: workerCount }, () => []);
  for (const [i, path] of allPaths.entries())
    chunks[i % workerCount]?.push(path);
  const batches = await Promise.all(
    chunks.map((chunk, i) => spawnBatchWorker(chunk, root, dir, i))
  );
  return assembleResult(batches.flat(), dir);
}

if (import.meta.main) runWorkerCli();
