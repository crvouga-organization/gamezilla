#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { isUtf8 } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';
import { type Plan, planMoves, type Registry } from './plan';
import { createRewriter, type Edit, type TextEdit } from './rewrite';

function git(...args: string[]) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

function list(...args: string[]) {
  return git('ls-files', '-z', ...args)
    .split('\0')
    .filter(Boolean);
}

function loadEdits(directory: string) {
  const byFile = new Map<string, TextEdit[]>();
  if (existsSync(directory)) {
    for (const name of readdirSync(directory)
      .filter((name) => name.endsWith('.json'))
      .sort()) {
      const edits: TextEdit[] = JSON.parse(
        readFileSync(`${directory}/${name}`, 'utf8')
      );
      for (const edit of edits) {
        const list = byFile.get(edit.file) ?? [];
        list.push(edit);
        byFile.set(edit.file, list);
      }
    }
  }
  return byFile;
}

function readText(file: string) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > 4 * 1024 * 1024) return;
  const buffer = readFileSync(file);
  if (buffer.includes(0) || !isUtf8(buffer)) return;
  return buffer.toString('utf8');
}

const FRAME_ALIASES =
  'pkgs/deterministic-scenario-shared-ts/src/stack-workspaces.json';

function prepare(plan: Plan, directory: string, registry: Registry) {
  const exact = loadEdits(`${directory}/text-edits`);
  const edits: Edit[] = [];
  const texts = new Map<string, string>();
  const rewrite = createRewriter(plan);
  for (const file of plan.tracked) {
    if (
      file === 'bun.lock' ||
      file === 'docs/PACKAGE_REORGANIZATION.md' ||
      file === `${directory}/registry.json` ||
      file.startsWith(`${directory}/text-edits/`) ||
      plan.remove.includes(file)
    )
      continue;
    const source = readText(file);
    if (source === undefined) continue;
    const text = rewrite(file, source, exact.get(file) ?? [], edits);
    exact.delete(file);
    if (text !== source) texts.set(plan.moves.files.get(file) ?? file, text);
  }
  if (exact.size)
    throw new Error(
      `Text edit requires tracked text file: ${[...exact.keys()].join(', ')}`
    );
  const scenario = registry.packages.find(
    ({ oldName }) => oldName === '@pkgs/deterministic-scenario-shared-ts'
  );
  if (scenario) {
    const file = plan.tracked.has(FRAME_ALIASES)
      ? FRAME_ALIASES
      : `${scenario.tier}/${scenario.context}/${scenario.newName}/src/stack-workspaces.json`;
    if (plan.tracked.has(file)) {
      // Legacy paths here are persisted crash identities. Read them before literal rewriting.
      const aliases: Record<string, string> = JSON.parse(
        readFileSync(file, 'utf8')
      );
      for (const { oldPath } of [...registry.packages, ...registry.apps]) {
        const current = plan.paths.get(oldPath);
        if (current !== undefined) aliases[current] = oldPath;
      }
      const destination = plan.moves.files.get(file) ?? file;
      texts.set(destination, JSON.stringify(aliases, null, 2) + '\n');
    }
  }
  return { edits, texts };
}

function apply(plan: Plan, texts: Map<string, string>) {
  const prune = new Set<string>();
  const index = [...plan.remove];
  for (const [from, to] of plan.moves.files) {
    mkdirSync(dirname(to), { recursive: true });
    renameReplacing(from, to);
    if (plan.tracked.has(from)) index.push(from, to);
    for (let dir = dirname(from); dir !== '.'; dir = dirname(dir))
      prune.add(dir);
  }
  for (const path of plan.remove) {
    unlinkSync(path);
    prune.add(dirname(path));
  }
  for (const dir of [...prune].sort((a, b) => b.length - a.length)) {
    if (readdirSync(dir).length === 0) rmdirSync(dir);
  }
  // Stage just the moves in one NUL-delimited batch, as git mv would. Keep
  // untracked files untracked and content rewrites separately reviewable.
  if (index.length)
    execFileSync(
      'git',
      ['update-index', '--add', '--remove', '-z', '--stdin'],
      { input: index.join('\0') + '\0' }
    );
  for (const [file, text] of texts) writeFileSync(file, text);
}

function options() {
  return parseArgs({
    args: process.argv.slice(2),
    options: {
      check: { type: 'boolean' },
      write: { type: 'boolean' },
      only: { type: 'string', multiple: true },
      'no-install': { type: 'boolean' },
      'no-generate': { type: 'boolean' },
      'no-format': { type: 'boolean' },
    },
    strict: true,
  }).values;
}

function regenerate(flags: ReturnType<typeof options>, changed: Set<string>) {
  const bun = (...args: string[]) =>
    execFileSync(process.execPath, args, { stdio: 'inherit' });
  if (!flags['no-install']) bun('install');
  if (!flags['no-generate']) {
    bun('run', 'cache:sync');
    bun('run', 'agents:sync');
  }
  if (flags['no-format']) return;
  const files = [...changed].filter(
    (path) =>
      /\.(?:[cm]?[jt]sx?|jsonc?|css)$/.test(path) &&
      lstatSync(path, { throwIfNoEntry: false })?.isFile()
  );
  const manifests = files.filter((path) => /(^|\/)package\.json$/.test(path));
  for (let i = 0; i < manifests.length; i += 250)
    bun('run', 'sort-package-json', ...manifests.slice(i, i + 250));
  for (let i = 0; i < files.length; i += 500)
    bun(
      'run',
      'biome',
      'format',
      '--write',
      '--no-errors-on-unmatched',
      ...files.slice(i, i + 500)
    );
}

function main() {
  const flags = options();
  if (Boolean(flags.check) === Boolean(flags.write))
    throw new Error('Choose --check or --write');
  process.chdir(git('rev-parse', '--show-toplevel').trimEnd());
  const directory = slashPath(relative(process.cwd(), import.meta.dirname));
  const registry: Registry = JSON.parse(
    readFileSync(`${directory}/registry.json`, 'utf8')
  );
  const plan = planMoves(
    registry,
    new Set(list('--cached')),
    list('--others', '--exclude-standard'),
    flags.only ?? []
  );
  const moved = plan.moves.files.size;
  const pending = moved + plan.remove.length > 0;
  const { edits, texts } = pending
    ? prepare(plan, directory, registry)
    : { edits: [], texts: new Map<string, string>() };
  const summary = {
    moved,
    removed: plan.remove.length,
    rewritten: texts.size,
    resolved: 0,
    heuristic: 0,
    manual: 0,
  };
  for (const edit of edits) summary[edit.kind]++;
  if (flags.write && pending) {
    apply(plan, texts);
    mkdirSync('.cache/reorg', { recursive: true });
    writeFileSync(
      '.cache/reorg/report.json',
      JSON.stringify(
        { summary, moves: Object.fromEntries(plan.moves.files), edits },
        null,
        2
      ) + '\n'
    );
    const changed = new Set(texts.keys());
    for (const [from, to] of plan.moves.files) {
      if (plan.tracked.has(from)) changed.add(to);
    }
    regenerate(flags, changed);
  }
  process.stdout.write(`[reorg] ${JSON.stringify(summary)}\n`);
}

main();
