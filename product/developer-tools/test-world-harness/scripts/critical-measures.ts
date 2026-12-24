// @io-wall-ok filesystem environment process

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceByName,
  workspaceOwner,
} from '@platform/fs-server/workspaces';
import { slashPath } from '@platform/os-shared/slash-path';
import { createCoverageMap, type FileCoverage } from 'istanbul-lib-coverage';
import { coverageWorkspaces } from './critical-dependencies';
import {
  buildInitialMap,
  buildInitialMapSync,
} from './critical-instrument-worker';
import { type RunResult, saveTestHistory } from './critical-test-history';
import { measureShards } from './critical-workers';

const root = findWorkspaceRoot(import.meta.dirname);

export { scheduleCoverage } from './critical-workers';

type Counts = readonly [number, number];
type Metrics = {
  statements: Counts;
  branches: Counts;
  changed: Counts;
  misses: string[];
};
type Sources = ReadonlyMap<string, readonly string[]>;

function git(...args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

export function addedLines(diff: string): Set<number> {
  const result = new Set<number>();
  for (const [, first, length] of diff.matchAll(
    /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm
  )) {
    const start = Number(first);
    const count = Number(length ?? 1);
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(count) ||
      count > 1_000_000
    )
      throw new Error('Invalid diff hunk');
    for (let offset = 0; offset < count; offset++) result.add(start + offset);
  }
  return result;
}

function changeEndpoints(base: string | undefined, head: string | undefined) {
  if (
    !base ||
    !head ||
    ![base, head].every((value) => /^[a-f0-9]{40}$/.test(value)) ||
    head === base
  )
    throw new Error('Invalid change range');
  return { base, head };
}

function gitDescends(ancestor: string, commit: string): boolean {
  try {
    git('merge-base', '--is-ancestor', ancestor, commit);
    return true;
  } catch {
    return false;
  }
}

export function coverageRange(
  env: Readonly<Record<string, string | undefined>>,
  checkout: string,
  parents: string,
  descends: (ancestor: string, commit: string) => boolean = gitDescends
): string {
  const event = env['GITHUB_EVENT_NAME'];
  const required = ['pull_request', 'merge_group'].includes(event ?? '');
  if (!env['PR_BASE'] && !env['PR_HEAD'] && !required)
    return env['GITHUB_ACTIONS'] === 'true' ? 'HEAD^' : 'HEAD';
  const { base, head } = changeEndpoints(env['PR_BASE'], env['PR_HEAD']);
  if (required && checkout !== env['GITHUB_SHA'])
    throw new Error('Checked-out revision changed');
  return candidateRange({ event, parents, checkout, base, head, descends });
}

function candidateRange({
  event,
  parents,
  checkout,
  base,
  head,
  descends,
}: {
  event: string | undefined;
  parents: string;
  checkout: string;
  base: string;
  head: string;
  descends: (ancestor: string, commit: string) => boolean;
}) {
  if (event === 'pull_request')
    return rangeFromCheckedOutMerge({
      parents,
      checkout,
      base,
      head,
      descends,
    });
  if (checkout !== head) throw new Error('Unexpected checkout for coverage');
  return base + '...' + head;
}

function rangeFromCheckedOutMerge({
  parents,
  checkout,
  base,
  head,
  descends,
}: {
  parents: string;
  checkout: string;
  base: string;
  head: string;
  descends: (ancestor: string, commit: string) => boolean;
}) {
  const [first, second, ...extra] = parents.split(' ');
  if (
    first === undefined ||
    second !== head ||
    extra.length > 0 ||
    !/^[a-f0-9]{40}$/.test(first) ||
    (first !== base && !descends(base, first))
  )
    throw new Error('PR merge parents changed');
  return first + '..' + checkout;
}

function changedFiles(snapshot: ReturnType<typeof criticalInputs>) {
  const ref = snapshot.range;
  const paths = git(
    'diff',
    '--no-renames',
    '--name-only',
    '-z',
    ref,
    '--'
  ).split('\0');
  const untracked = new Set(
    git('ls-files', '--others', '--exclude-standard', '-z').split('\0')
  );
  const changed = new Set(paths);
  return (path: string) => {
    if (untracked.has(path)) return undefined;
    if (!changed.has(path)) return new Set<number>();
    return addedLines(
      git(
        'diff',
        '--no-renames',
        '--no-ext-diff',
        '--text',
        '-U0',
        ref,
        '--',
        path
      )
    );
  };
}

function recordOf(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid execution record');
  return Object.fromEntries(Object.entries(value));
}

function increment(current: number | undefined, amount: unknown): number {
  if (
    current === undefined ||
    typeof amount !== 'number' ||
    amount < 0 ||
    !Number.isSafeInteger(current + amount)
  )
    throw new Error('Invalid execution counter');
  return current + amount;
}

function addHits(counts: Record<string, number>, raw: unknown) {
  const actual = recordOf(raw);
  if (Object.keys(actual).length !== Object.keys(counts).length)
    throw new Error('Missing execution counters');
  for (const id of Object.keys(counts))
    counts[id] = increment(counts[id], actual[id]);
}

export function mergeExecution(file: FileCoverage, hash: string, raw: unknown) {
  const row = recordOf(raw);
  if (row['path'] !== file.path || row['hash'] !== hash)
    throw new Error('Unexpected execution identity ' + file.path);
  for (const key of ['statementMap', 'fnMap', 'branchMap'] as const)
    if (JSON.stringify(row[key]) !== JSON.stringify(file[key]))
      throw new Error('Unexpected ' + key + ' for ' + file.path);
  addHits(file.s, row['s']);
  addHits(file.f, row['f']);
  const branches = recordOf(row['b']);
  if (Object.keys(branches).length !== Object.keys(file.b).length)
    throw new Error('Missing branch counters');
  for (const [id, counts] of Object.entries(file.b)) {
    const hits = branches[id];
    if (!Array.isArray(hits) || hits.length !== counts.length)
      throw new Error('Wrong branch arity');
    for (const [i, count] of counts.entries())
      counts[i] = increment(count, hits[i]);
  }
}

function mergeShard(
  output: string,
  hashes: Map<string, string>,
  map: ReturnType<typeof createCoverageMap>
) {
  for (const line of readFileSync(output, 'utf8').trim().split('\n')) {
    const data: unknown = JSON.parse(line);
    for (const [key, raw] of Object.entries(recordOf(data))) {
      const hash = hashes.get(key);
      if (!hash) throw new Error('Unknown execution source ' + key);
      mergeExecution(map.fileCoverageFor(key), hash, raw);
    }
  }
}

async function collect(sources: Sources, width: number) {
  const dir = mkdtempSync(join(tmpdir(), 'critical-execution-'));
  try {
    const { map, hashes, digest } = await buildInitialMap(sources, root, dir);
    const shards = await measureShards({
      root,
      dir,
      digest,
      packages: [...sources.keys()],
      width,
    });
    for (const { output } of shards) mergeShard(output, hashes, map);
    return { map, reports: shards.map((shard) => shard.xml) };
  } finally {
    removeTree(dir);
  }
}

export function intersectsChanges(
  first: number,
  last: number,
  lines: ReadonlySet<number>
): boolean {
  if (
    !Number.isSafeInteger(first) ||
    !Number.isSafeInteger(last) ||
    last < first ||
    last - first > 1_000_000
  )
    throw new Error('Invalid statement range');
  for (let line = first; line <= last; line++) if (lines.has(line)) return true;
  return false;
}

function collectChanged(
  file: FileCoverage,
  lines: Set<number> | undefined,
  misses: string[]
): Counts {
  let total = 0;
  let hit = 0;
  for (const [id, range] of Object.entries(file.statementMap)) {
    if (lines && !intersectsChanges(range.start.line, range.end.line, lines))
      continue;
    total++;
    if ((file.s[id] ?? 0) > 0) hit++;
    else misses.push(file.path + '#' + String(range.start.line));
  }
  return [hit, total];
}

export async function measures(
  sources: Sources,
  snapshot: ReturnType<typeof criticalInputs>,
  width = 1
) {
  const { map, reports } = await collect(sources, width);
  return { execution: summarize(sources, snapshot, map), reports };
}

function summarize(
  sources: Sources,
  snapshot: ReturnType<typeof criticalInputs>,
  map: ReturnType<typeof createCoverageMap>
) {
  const changed = changedFiles(snapshot);
  const result: Record<string, Metrics> = {};
  const names = new Map(
    readWorkspaces(root).map(({ name, path }) => [path, name])
  );
  for (const [pkg, paths] of sources) {
    const misses: string[] = [];
    const group = createCoverageMap();
    let hit = 0;
    let total = 0;
    for (const path of paths) {
      const key = slashPath(relative(root, path));
      const file = map.fileCoverageFor(key);
      group.addFileCoverage(file);
      const [covered, count] = collectChanged(file, changed(key), misses);
      hit += covered;
      total += count;
    }
    const { statements, branches } = group.getCoverageSummary();
    const name = names.get(pkg);
    if (name === undefined)
      throw new Error('Unknown critical workspace ' + pkg);
    result[name] = {
      statements: [statements.covered, statements.total],
      branches: [branches.covered, branches.total],
      changed: [hit, total],
      misses,
    };
  }
  return result;
}

export function assertCriticalManifest(value: unknown, name: string) {
  const manifest = recordOf(value);
  const scripts = recordOf(manifest['scripts']);
  if (
    manifest['name'] !== name ||
    scripts['test'] !== 'bun test tests' ||
    'pretest' in scripts ||
    'posttest' in scripts
  )
    throw new Error('Changed critical test command ' + name);
}

function checkPlans(names: readonly string[]) {
  if (!names.length || new Set(names).size !== names.length)
    throw new Error('Invalid critical package inventory');
  const workspaces = readWorkspaces(root);
  for (const name of names)
    assertCriticalManifest(workspaceByName(workspaces, name).manifest, name);
}

export function criticalInputs(names: readonly string[]) {
  checkPlans(names);
  const inputs = [
    ...coverageWorkspaces(root, names),
    'bun.lock',
    'bunfig.toml',
    'tsconfig.json',
    'tsconfig.paths.json',
    'patches',
    'tsconfig.base.json',
    'package.json',
    'workspace-tools.json',
    'platform/testing/test-runtime-shared/src/junit-cases.ts',
    'product/developer-tools/test-world-harness/scripts',
    'product/developer-tools/test-world-harness/src',
    'product/developer-tools/test-world-harness/package.json',
    'product/developer-tools/release-gate-harness/scripts',
    'product/developer-tools/release-gate-harness/package.json',
    'platform/build/workspace-cli-harness/scripts',
    'platform/build/workspace-cli-harness/package.json',
  ];
  if (
    ['pull_request', 'merge_group'].includes(
      process.env['GITHUB_EVENT_NAME'] ?? ''
    ) &&
    git('status', '--porcelain=v1', '--untracked-files=all', '--', ...inputs)
      .length
  )
    throw new Error('Dirty critical inputs in hosted verification');
  const digest = inputDigest(inputs, new Set(names));
  const head = git('rev-parse', 'HEAD').trim();
  const range = coverageRange(
    process.env,
    head,
    git('show', '-s', '--format=%P', 'HEAD').trim()
  );
  return { head, range, digest };
}

function unmeasuredSource(file: string): boolean {
  return (
    /\.[cm]?[jt]sx?$/.test(file) &&
    (!/\.[cm]?tsx?$/.test(file) ||
      /\.(?:test|spec|bench)\.[cm]?tsx?$/.test(file) ||
      /\/(?:dist|node_modules|__snapshots__|\.cache|\.turbo)\//.test(file))
  );
}

function inputDigest(inputs: readonly string[], measured: ReadonlySet<string>) {
  const files = git(
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    ...inputs
  )
    .split('\0')
    .filter(Boolean)
    .sort();
  const ownerOf = workspaceOwner(readWorkspaces(root), root);
  const digest = createHash('sha256');
  for (const file of files) {
    const owner = ownerOf(file);
    if (
      owner !== undefined &&
      measured.has(owner.name) &&
      file.startsWith(owner.path + '/src/') &&
      unmeasuredSource(file)
    )
      throw new Error('Unmeasured source ' + file);
    const path = join(root, file);
    if (!existsSync(path)) continue;
    if (!lstatSync(path).isFile())
      throw new Error('Expected regular input ' + file);
    const content = readFileSync(path);
    digest.update(JSON.stringify([file, content.length])).update(content);
  }
  return digest.digest('hex');
}

function indexedSources(dir: string) {
  const paths = git(
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    dir + '/src/'
  )
    .split('\0')
    .filter((file) => /\.[cm]?tsx?$/.test(file) && !/\.d\.[cm]?ts$/.test(file))
    .map((path) => join(root, path))
    .filter((path) => existsSync(path))
    .sort();
  if (!paths.length) throw new Error('Missing critical source files ' + dir);
  return paths;
}

export function criticalInventory(names: readonly string[]) {
  const snapshot = criticalInputs(names);
  const workspaces = readWorkspaces(root);
  const paths = new Map(
    names.map((name) => [name, workspaceByName(workspaces, name).path])
  );
  const sources = new Map(
    [...paths.values()].map((path) => [path, indexedSources(path)])
  );
  const dir = mkdtempSync(join(tmpdir(), 'critical-inventory-'));
  try {
    const { map } = buildInitialMapSync(sources, root, dir);
    const execution = summarize(sources, snapshot, map);
    const inventory = Object.fromEntries(
      Object.entries(execution).map(([name, row]) => [
        name,
        {
          changed: row.changed[1],
          statements: row.statements[1],
          branches: row.branches[1],
          files: sources.get(workspaceByName(workspaces, name).path)?.length,
        },
      ])
    );
    const after = criticalInputs(names);
    if (
      snapshot.head !== after.head ||
      snapshot.range !== after.range ||
      snapshot.digest !== after.digest
    )
      throw new Error('Inventory inputs changed');
    return { ...snapshot, inventory };
  } finally {
    removeTree(dir);
  }
}

export function criticalSession(names: readonly string[]) {
  const snapshot = criticalInputs(names);
  function record<T>(
    run: { dir: string; started: number; expected: number },
    results: readonly RunResult[],
    validate: () => T
  ) {
    const save = (validated: boolean) => {
      if (JSON.stringify(criticalInputs(names)) !== JSON.stringify(snapshot))
        throw new Error('Critical inputs changed during verification');
      saveTestHistory(
        run.dir,
        {
          digest: snapshot.digest,
          started: run.started,
          expected: run.expected,
          validated,
        },
        results
      );
    };
    let report: T;
    try {
      report = validate();
    } catch (error) {
      save(false);
      throw error;
    }
    save(true);
    return report;
  }
  return { snapshot, record };
}
