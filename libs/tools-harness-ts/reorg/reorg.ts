#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { isUtf8 } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';
import { purgeDestinations, purgeSources } from './leftovers';
import { allowanceMatcher, readAllowances } from './manual-allow';
import { type Plan, planMoves } from './plan';
import planDocument from './plan-document.json';
import { formatProblems, type Problem } from './problems';
import { recordWorkspaceMoves } from './recorded-workspaces';
import { type Registry, readRegistry } from './registry';
import { countKinds, manualReport, manualSummary } from './report';
import {
  isDirectory,
  listFiles,
  parentDirectories,
  repositoryRoot,
} from './repository';
import { createRewriter, type Edit } from './rewrite';
import { countProblem, loadTextEdits } from './text-edits';

const MAX_TEXT_BYTES = 4 * 1024 * 1024;
const REPORT_DIRECTORY = '.cache/reorg';
const HISTORICAL_FILES = ['bun.lock', planDocument.path];
const OLD_LAYOUT_DATA = [
  'gen-registry.py',
  'manual-allow.json',
  'registry.json',
];
const OLD_LAYOUT_DATA_DIRECTORIES = ['fixtures-validate', 'text-edits'];

interface Engine {
  readonly directory: string;
  readonly textEdits: string;
  readonly keepsOld: (file: string) => boolean;
  readonly registry: Registry;
}

interface Prepared {
  readonly edits: readonly Edit[];
  readonly allowed: number;
  readonly texts: ReadonlyMap<string, string>;
  readonly problems: readonly Problem[];
}

function readText(file: string): string | undefined {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > MAX_TEXT_BYTES) return undefined;
  const buffer = readFileSync(file);
  if (buffer.includes(0) || !isUtf8(buffer)) return undefined;
  return buffer.toString('utf8');
}

function keepsOldNames(directory: string, registryFile: string) {
  const files = new Set([
    ...HISTORICAL_FILES,
    ...OLD_LAYOUT_DATA.map((name) => `${directory}/${name}`),
    registryFile,
  ]);
  const prefixes = OLD_LAYOUT_DATA_DIRECTORIES.map(
    (name) => `${directory}/${name}/`
  );
  return (file: string) =>
    files.has(file) || prefixes.some((prefix) => file.startsWith(prefix));
}

function prepare(
  plan: Plan,
  { directory, textEdits, keepsOld, registry }: Engine
): Prepared {
  const exact = loadTextEdits(textEdits);
  const isAllowed = allowanceMatcher(
    readAllowances(`${directory}/manual-allow.json`)
  );
  const edits: Edit[] = [];
  const problems: Problem[] = [];
  const texts = new Map<string, string>();
  const rewrite = createRewriter(plan);
  let allowed = 0;
  for (const file of plan.tracked) {
    if (keepsOld(file) || plan.remove.includes(file)) continue;
    const source = readText(file);
    if (source === undefined) continue;
    const result = rewrite(file, source, exact.get(file) ?? []);
    exact.delete(file);
    const kept = result.edits.filter(
      ({ kind }) => kind !== 'manual' || !isAllowed(file)
    );
    allowed += result.edits.length - kept.length;
    edits.push(...kept);
    problems.push(...result.problems);
    if (result.text !== source)
      texts.set(plan.moves.files.get(file) ?? file, result.text);
  }
  recordWorkspaceMoves(plan, registry, texts);
  for (const edit of [...exact.values()].flat()) {
    const { kind, message } = countProblem(edit, 0);
    problems.push({ kind, message: `${message} (not a tracked text file)` });
  }
  return { edits, allowed, texts, problems };
}

function removeEmptyParents(paths: readonly string[]): void {
  const parents = [...new Set(paths.flatMap(parentDirectories))];
  for (const directory of parents.sort((a, b) => b.length - a.length)) {
    if (readdirSync(directory).length === 0) rmdirSync(directory);
  }
}

function stageMoves(plan: Plan): void {
  const tracked = [...plan.moves.files].filter(([from]) =>
    plan.tracked.has(from)
  );
  const index = [...plan.remove, ...tracked.flat()];
  if (index.length === 0) return;
  execFileSync('git', ['update-index', '--add', '--remove', '-z', '--stdin'], {
    input: `${index.join('\0')}\0`,
  });
}

function apply(plan: Plan, texts: ReadonlyMap<string, string>): void {
  assert.ok(
    plan.remove.every((file) => !plan.moves.files.has(file)),
    'Cannot both move and remove a file'
  );
  for (const [from, to] of plan.moves.files) {
    mkdirSync(dirname(to), { recursive: true });
    renameReplacing(from, to);
  }
  for (const path of plan.remove) unlinkSync(path);
  removeEmptyParents([...plan.moves.files.keys(), ...plan.remove]);
  stageMoves(plan);
  for (const [file, text] of texts) writeFileSync(file, text);
}

function options() {
  return parseArgs({
    args: process.argv.slice(2),
    options: {
      check: { type: 'boolean' },
      write: { type: 'boolean' },
      only: { type: 'string', multiple: true },
      registry: { type: 'string' },
      'text-edits': { type: 'string' },
      'purge-ignored': { type: 'boolean' },
      'no-install': { type: 'boolean' },
      'no-generate': { type: 'boolean' },
      'no-format': { type: 'boolean' },
    },
    strict: true,
  }).values;
}

type Flags = ReturnType<typeof options>;

function bun(...args: readonly string[]): void {
  execFileSync(process.execPath, [...args], { stdio: 'inherit' });
}

function formatChanged(changed: ReadonlySet<string>): void {
  const files = [...changed].filter(
    (path) =>
      /\.(?:[cm]?[jt]sx?|jsonc?|css)$/.test(path) &&
      lstatSync(path, { throwIfNoEntry: false })?.isFile()
  );
  const manifests = files.filter((path) => /(^|\/)package\.json$/.test(path));
  for (let i = 0; i < manifests.length; i += 250)
    bun('run', 'sort-package-json', ...manifests.slice(i, i + 250));
  const format = ['format', '--write', '--no-errors-on-unmatched'];
  for (let i = 0; i < files.length; i += 500)
    bun('run', 'biome', ...format, ...files.slice(i, i + 500));
}

function regenerate(flags: Flags, changed: ReadonlySet<string>): void {
  if (!flags['no-install']) bun('install');
  if (!flags['no-generate']) {
    bun('run', 'cache:sync');
    bun('run', 'agents:sync');
  }
  if (!flags['no-format']) formatChanged(changed);
}

function writeReports(
  plan: Plan,
  summary: object,
  { edits }: Prepared,
  purged: readonly string[]
): void {
  const moves = Object.fromEntries(plan.moves.files);
  mkdirSync(REPORT_DIRECTORY, { recursive: true });
  writeFileSync(
    `${REPORT_DIRECTORY}/report.json`,
    `${JSON.stringify({ summary, moves, purged, edits }, null, 2)}\n`
  );
  writeFileSync(`${REPORT_DIRECTORY}/manual-by-file.txt`, manualReport(edits));
}

function load(flags: Flags) {
  const invokedFrom = process.cwd();
  const root = repositoryRoot(invokedFrom);
  const directory = slashPath(relative(root, import.meta.dirname));
  const registryFile = flags.registry
    ? resolve(invokedFrom, flags.registry)
    : resolve(root, directory, 'registry.json');
  const textEdits = flags['text-edits']
    ? resolve(invokedFrom, flags['text-edits'])
    : resolve(root, directory, 'text-edits');
  if (!isDirectory(textEdits)) throw new Error(`No text edits at ${textEdits}`);
  process.chdir(root);
  const registry = readRegistry(registryFile);
  const { plan, problems } = planMoves({
    registry,
    tracked: new Set(listFiles('.', '--cached')),
    untracked: listFiles('.', '--others', '--exclude-standard'),
    only: flags.only ?? [],
    purge: flags['purge-ignored'] === true,
  });
  const keepsOld = keepsOldNames(
    directory,
    slashPath(relative(root, registryFile))
  );
  return {
    plan,
    problems,
    engine: { directory, textEdits, keepsOld, registry },
  };
}

function write(
  plan: Plan,
  prepared: Prepared,
  flags: Flags,
  summary: object
): void {
  const pending = plan.moves.files.size + plan.remove.length > 0;
  const purge = flags['purge-ignored'] === true;
  if (purge) purgeDestinations(plan.states, plan.leftovers);
  if (pending) apply(plan, prepared.texts);
  if (purge) purgeSources(plan.states, plan.leftovers);
  if (!pending) return;
  writeReports(plan, summary, prepared, purge ? purgedPaths(plan) : []);
  const moved = [...plan.moves.files]
    .filter(([from]) => plan.tracked.has(from))
    .map(([, to]) => to);
  regenerate(flags, new Set([...prepared.texts.keys(), ...moved]));
}

function purgedPaths({ leftovers }: Plan): readonly string[] {
  return [...leftovers.atSources, ...leftovers.atDestinations];
}

function main(): void {
  const flags = options();
  if (Boolean(flags.check) === Boolean(flags.write))
    throw new Error('Choose --check or --write');
  const { plan, problems, engine } = load(flags);
  const moved = plan.moves.files.size;
  const removed = plan.remove.length;
  const prepared: Prepared =
    moved + removed > 0
      ? prepare(plan, engine)
      : { edits: [], allowed: 0, texts: new Map(), problems: [] };
  const found = [...problems, ...prepared.problems];
  const summary = {
    moved,
    removed,
    rewritten: prepared.texts.size,
    ...countKinds(prepared.edits, prepared.allowed),
    leftovers: purgedPaths(plan).length,
  };
  process.stdout.write(manualSummary(prepared.edits));
  process.stdout.write(`[reorg] ${JSON.stringify(summary)}\n`);
  if (found.length > 0) {
    process.stderr.write(formatProblems(found));
    process.exitCode = 1;
    return;
  }
  if (flags.write) write(plan, prepared, flags, summary);
}

main();
