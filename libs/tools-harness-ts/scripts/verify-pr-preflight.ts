#!/usr/bin/env bun
// @io-wall-ok process environment filesystem

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findNamingViolations } from '../naming/naming-rules';
import {
  governanceInvariantViolations,
  isWatchedGovernanceFile,
  reviewedFiles,
} from './governance-violations';
import { isRecord, isString, recordOf } from './json-narrow';
import { syncAgentCommands, trackedPaths } from './sync-agent-commands';
import { syncAgentMcp } from './sync-agent-mcp';
import { typecheckViolations } from './toolchain-policy';
import { agentScopeViolations, parseLabelList } from './verify-agent-pr-scope';
import { readWorkspaceModel, repositoryWorkspace } from './workspace-model';

const ROOT = join(import.meta.dirname, '../../..');

const SKIP_CI_PATTERN =
  /\[(skip ci|ci skip|no ci|skip actions|actions skip)\]|^\s*skip-checks\s*:\s*true\b/im;

export type CommitEntry = {
  readonly sha: string;
  readonly message: string;
};

export function findSkipCiDirective(text: string): string | null {
  const match = SKIP_CI_PATTERN.exec(text);
  return match === null ? null : match[0].trim();
}

export function skipCiViolations(input: {
  readonly commits: readonly CommitEntry[];
  readonly title?: string | undefined;
  readonly body?: string | undefined;
}): readonly string[] {
  const sources: readonly (readonly [string, string | undefined])[] = [
    ['PR title', input.title],
    ['PR body', input.body],
    ...input.commits.map((commit): readonly [string, string] => [
      `commit ${commit.sha.slice(0, 7)}`,
      commit.message,
    ]),
  ];
  const errors: string[] = [];
  for (const [label, text] of sources) {
    if (text === undefined || text.length === 0) continue;
    const hit = findSkipCiDirective(text);
    if (hit !== null) {
      errors.push(
        `verify-pr-preflight: ${label} contains CI-skip directive "${hit}"`
      );
    }
  }
  return errors;
}

export function readRangeCommits(
  base: string | undefined,
  head: string | undefined,
  root: string
): readonly CommitEntry[] {
  if (!base || !head) return [];
  const log = spawnSync(
    'git',
    ['log', '-z', '--format=%H%x00%B', `${base}..${head}`],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  if (log.status !== 0) {
    throw new Error(`git log ${base}..${head} failed: ${log.stderr}`);
  }
  const entries: CommitEntry[] = [];
  const fields = log.stdout.split('\0');
  for (let index = 0; index < fields.length - 1; index += 2) {
    const sha = fields[index];
    const message = fields[index + 1];
    if (!sha || message === undefined) throw new Error('Invalid commit record');
    entries.push({ sha, message });
  }
  return entries;
}

export type ChangedFiles = {
  readonly allChanged: readonly string[];
  readonly amtChanged: readonly string[];
};

export function parseChangedFiles(nameStatusZ: string): ChangedFiles {
  const fields = nameStatusZ.split('\0');
  const allChanged: string[] = [];
  const amtChanged: string[] = [];
  for (let index = 0; index < fields.length - 1; index += 2) {
    const status = fields[index] ?? '';
    const path = fields[index + 1] ?? '';
    if (path.length === 0) continue;
    allChanged.push(path);
    if (status === 'A' || status === 'M' || status === 'T') {
      amtChanged.push(path);
    }
  }
  return { allChanged, amtChanged };
}

function untrackedPaths(root: string): readonly string[] {
  const listed = spawnSync(
    'git',
    ['ls-files', '-z', '--others', '--exclude-standard'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  if (listed.status !== 0)
    throw new Error('git ls-files failed: ' + listed.stderr);
  return listed.stdout.split('\0').filter((path) => path.length > 0);
}

export function readChangedFiles(
  base: string | undefined,
  head: string | undefined,
  root: string
): ChangedFiles {
  if (base && head) {
    const diff = spawnSync(
      'git',
      [
        'diff',
        '--no-renames',
        '--name-status',
        '-z',
        '--diff-filter=AMTD',
        `${base}...${head}`,
        '--',
        '.',
      ],
      { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
    );
    if (diff.status !== 0) {
      throw new Error(`git diff ${base}...${head} failed: ${diff.stderr}`);
    }
    return parseChangedFiles(diff.stdout);
  }
  const localDiff = spawnSync(
    'git',
    [
      'diff',
      '--no-renames',
      '--name-status',
      '-z',
      '--diff-filter=AMTD',
      'HEAD',
      '--',
      '.',
    ],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  if (localDiff.status !== 0)
    throw new Error('git diff failed: ' + localDiff.stderr);
  const parsed = parseChangedFiles(localDiff.stdout);
  const untracked = untrackedPaths(root);
  return {
    allChanged: [...new Set([...parsed.allChanged, ...untracked])],
    amtChanged: [...new Set([...parsed.amtChanged, ...untracked])],
  };
}

function formatNamingErrors(paths: readonly string[]): readonly string[] {
  return findNamingViolations(paths).map((v) => {
    const parent = v.path.includes('/')
      ? v.path.slice(0, v.path.lastIndexOf('/') + 1)
      : '';
    return `[lint:naming] ${v.kind} ${v.path} -> ${parent}${v.suggested}`;
  });
}

export type BrandCollector = (
  paths: readonly string[],
  identityJson: string | undefined
) => Promise<readonly string[]>;

async function defaultBrandErrors(
  paths: readonly string[],
  identityJson: string | undefined
): Promise<readonly string[]> {
  const { collectBrandPolicyErrors } = await import('./verify-brand-policy');
  return collectBrandPolicyErrors(paths, identityJson).errors;
}

export async function nonDocsErrors(
  amtChanged: readonly string[],
  identityJson: string | undefined,
  collectBrand: BrandCollector = defaultBrandErrors,
  root = ROOT
): Promise<readonly string[]> {
  if (amtChanged.length === 0) return [];
  const { sourceCommentViolationsForPaths } = await import(
    './verify-source-comments'
  );
  const brandErrors = await collectBrand(amtChanged, identityJson);
  const comments = sourceCommentViolationsForPaths(amtChanged, root);
  const { macroFileViolations } = await import('./lingui-macro-files');
  return [
    ...brandErrors,
    ...comments,
    ...macroFileViolations(amtChanged, root),
  ];
}

async function regressionErrors(
  paths: readonly string[]
): Promise<readonly string[]> {
  if (!paths.some((path) => /\.(?:tsx?|feature|json)$/.test(path))) return [];
  const { changedRegressionErrors } = await import('./changed-regressions');
  return changedRegressionErrors(ROOT, paths);
}

async function dbcRegressionErrors(
  base: string | undefined,
  head: string | undefined,
  paths: readonly string[]
): Promise<readonly string[]> {
  if (!paths.some((path) => /\.[cm]?[jt]sx?$/.test(path))) return [];
  const { dbcChangedRegressionErrors } = await import(
    './dbc-changed-regressions'
  );
  return dbcChangedRegressionErrors({
    root: ROOT,
    base,
    head,
    changedPaths: paths,
  });
}

function scenarioCatalog(path: string) {
  const pkg = repositoryWorkspace().owner(path);
  return (
    pkg?.tier === 'product' &&
    pkg.layer === 'harness' &&
    path === pkg.dir + '/catalog.json'
  );
}

function lostScenarioCoverageErrors(
  base: string | undefined,
  paths: readonly string[]
): readonly string[] {
  if (!base || !paths.some(scenarioCatalog)) return [];
  const compared = spawnSync(
    process.execPath,
    [
      'libs/scenario-player-harness-ts/scripts/scenario.ts',
      'losses',
      '--since',
      base,
    ],
    { cwd: ROOT, encoding: 'utf8' }
  );
  return compared.status === 0
    ? []
    : [
        `verify-pr-preflight: scenario coverage\n${compared.stdout}${compared.stderr}`,
      ];
}

async function userTextErrors(
  tracked: readonly string[]
): Promise<readonly string[]> {
  const { userTextViolationsForPaths } = await import('./user-text-contract');
  return userTextViolationsForPaths(tracked, ROOT);
}

export function isDocsOnly(paths: readonly string[]): boolean {
  return (
    paths.length > 0 &&
    paths.every((path) =>
      [
        'README.md',
        'CONTRIBUTING.md',
        'SECURITY.md',
        'THIRD_PARTY_NOTICES.md',
      ].includes(path)
    )
  );
}

function reviewedPolicyErrors(root: string): readonly string[] {
  const files: Record<string, string | null> = {};
  for (const path of reviewedFiles.keys()) {
    const file = join(root, path);
    files[path] = lstatSync(file, { throwIfNoEntry: false })?.isFile()
      ? readFileSync(file, 'utf8')
      : null;
  }
  return governanceInvariantViolations(files);
}

function governanceTexts(
  paths: readonly string[]
): Readonly<Record<string, string | null>> {
  const texts: Record<string, string | null> = {};
  for (const path of paths) {
    if (!isWatchedGovernanceFile(path)) continue;
    const absolute = join(ROOT, path);
    texts[path] = existsSync(absolute) ? readFileSync(absolute, 'utf8') : null;
  }
  return texts;
}

export function manifestTypecheckErrors(
  path: string,
  text: string
): readonly string[] {
  const manifest: unknown = JSON.parse(text);
  if (!isRecord(manifest) || !isRecord(manifest['scripts']))
    return [path + ' needs a scripts object'];
  const tc = manifest['scripts']['tc'];
  if (typeof tc !== 'string' || !tc.startsWith('tsc '))
    return [path + ' must run the TypeScript compiler directly'];
  const declarations = {
    ...manifestDependencies(manifest['dependencies']),
    ...manifestDependencies(manifest['devDependencies']),
  };
  return typecheckViolations({
    scripts: { tc },
    dependencies: declarations,
  }).map((message) => path + ' ' + message);
}

function manifestDependencies(
  value: unknown
): Readonly<Record<string, string>> {
  return recordOf(isString)(value) ? value : {};
}

function checkTypecheckCommands(paths: readonly string[]): readonly string[] {
  return paths
    .filter(
      (path) =>
        path.endsWith('/package.json') &&
        repositoryWorkspace().byDir.get(path.slice(0, -'/package.json'.length))
          ?.language === 'typescript'
    )
    .flatMap((path) =>
      manifestTypecheckErrors(path, readFileSync(join(ROOT, path), 'utf8'))
    );
}

function scopeErrors(
  docsOnly: boolean,
  base: string | undefined,
  head: string | undefined,
  changed: ChangedFiles
): readonly string[] {
  if (
    Boolean(base) !== Boolean(head) ||
    (process.env['GITHUB_EVENT_NAME'] === 'pull_request' && (!base || !head))
  )
    return ['verify-pr-preflight: missing pull request range'];
  if (!docsOnly || isDocsOnly(changed.allChanged)) return [];
  return [
    'verify-pr-preflight: documentation shortcut disagrees with the checked-out PR range',
  ];
}

function declarations(path: string, ts: typeof import('typescript')): string[] {
  if (!/\.[cm]?[jt]sx?$/.test(path)) return [];
  const source = ts.createSourceFile(
    path,
    readFileSync(join(ROOT, path), 'utf8'),
    ts.ScriptTarget.Latest
  );
  const symbols: string[] = [];
  for (const statement of source.statements) {
    if (
      !ts.canHaveModifiers(statement) ||
      !ts
        .getModifiers(statement)
        ?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    )
      continue;
    const items = ts.isVariableStatement(statement)
      ? statement.declarationList.declarations
      : [statement];
    for (const item of items) {
      if (!('name' in item) || !item.name) continue;
      const line =
        source.getLineAndCharacterOfPosition(item.getStart(source)).line + 1;
      symbols.push(item.name.getText(source) + '#' + String(line));
    }
  }
  return symbols;
}

export async function impactReport(paths: readonly string[], root: string) {
  const { readImportGraph } = await import('./cache-file-reach');
  const model = readWorkspaceModel(root);
  const graph = readImportGraph(root);
  const affected = new Set(paths);
  for (const file of affected) {
    for (const parent of graph.importersOf.get(file) ?? [])
      affected.add(parent);
  }
  const groups = new Map<string, string[]>();
  const owners = new Set(paths.map((file) => model.owner(file)?.name));
  for (const file of affected) {
    const pkg = model.owner(file);
    if (pkg?.language !== 'typescript') continue;
    const tests = groups.get(pkg.name) ?? [];
    if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(file)) tests.push(file);
    groups.set(pkg.name, tests);
  }
  return {
    files: affected.size,
    affectedPackages: groups.size,
    packages: [...groups.entries()]
      .filter(([name]) => owners.has(name))
      .sort(([a], [b]) => a.localeCompare(b, 'en'))
      .map(([owner, tests]) => ({
        owner,
        testCount: tests.length,
        tests: tests.sort().slice(0, 12),
        check: 'mise run check -- ' + owner,
      })),
    consumers: [...groups.keys()].filter((name) => !owners.has(name)).sort(),
    verification: 'mise run verify-pr',
    scope:
      'Static import paths for navigation only. Dynamic consumers and deployment gates require full verification.',
  };
}

async function reportSuccess(
  tracked: readonly string[],
  changed: ChangedFiles,
  docsOnly: boolean
): Promise<void> {
  const index = process.argv.indexOf('--impact');
  if (index === -1) {
    process.stdout.write(
      `verify-pr-preflight: ok (${String(tracked.length)} tracked files, ${String(changed.amtChanged.length)} changed non-deleted files, docsOnly=${String(docsOnly)})\n`
    );
    return;
  }
  const requested = process.argv.slice(index + 1);
  for (const path of requested)
    if (!tracked.includes(path))
      throw new Error('Unknown repository file ' + path);
  const paths = requested.length ? requested : changed.allChanged;
  const { default: ts } = await import('typescript');
  const modules = paths
    .filter((path) => tracked.includes(path))
    .map((path) => ({ path, exports: declarations(path, ts) }));
  process.stdout.write(
    JSON.stringify({ ...(await impactReport(paths, ROOT)), modules }) + '\n'
  );
}

async function codeChangeErrors(input: {
  readonly docsOnly: boolean;
  readonly base: string | undefined;
  readonly head: string | undefined;
  readonly changed: ChangedFiles;
  readonly tracked: readonly string[];
}): Promise<readonly string[]> {
  if (input.docsOnly) return [];
  const identityJson =
    process.env['PRODUCT_IDENTITY_JSON'] ||
    process.env['VERIFY_BRAND_IDENTITY_JSON'];
  return [
    ...(await nonDocsErrors(input.changed.amtChanged, identityJson)),
    ...(await regressionErrors(input.changed.allChanged)),
    ...(await dbcRegressionErrors(
      input.base,
      input.head,
      input.changed.allChanged
    )),
    ...lostScenarioCoverageErrors(input.base, input.changed.allChanged),
    ...(await userTextErrors(input.tracked)),
  ];
}

export async function runPrPreflight(): Promise<number> {
  const docsOnly =
    process.argv.includes('--docs-only') || process.env['DOCS_ONLY'] === 'true';
  const tracked = trackedPaths(ROOT);
  if (tracked === undefined) {
    console.error('verify-pr-preflight: git ls-files failed');
    return 1;
  }
  const base = process.env['PR_BASE']?.trim();
  const head = process.env['PR_HEAD']?.trim();
  const changed = readChangedFiles(base, head, ROOT);
  const allErrors = [
    ...scopeErrors(docsOnly, base, head, changed),
    ...reviewedPolicyErrors(ROOT),
    ...checkTypecheckCommands(changed.amtChanged),
    ...syncAgentCommands(true, tracked).errors,
    ...syncAgentMcp(true),
    ...formatNamingErrors(tracked),
    ...agentScopeViolations({
      actor: process.env['PR_AUTHOR'] ?? '',
      labels: parseLabelList(process.env['PR_LABELS']),
      changedPaths: changed.allChanged,
      files: governanceTexts(changed.allChanged),
    }),
    ...skipCiViolations({
      commits: readRangeCommits(base, head, ROOT),
      title: process.env['PR_TITLE'],
      body: process.env['PR_BODY'],
    }),
    ...(await codeChangeErrors({ docsOnly, base, head, changed, tracked })),
  ];
  if (allErrors.length > 0) {
    for (const err of allErrors) console.error(err);
    return 1;
  }
  await reportSuccess(tracked, changed, docsOnly);
  return 0;
}

if (import.meta.main) {
  process.exit(await runPrPreflight());
}
