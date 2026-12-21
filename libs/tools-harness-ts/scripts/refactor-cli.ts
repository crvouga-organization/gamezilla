#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import type { Options, Report } from './agent-output';
import { P10_EXCEPTIONS } from './p10-policy';
import {
  listWorkspacePackages,
  normalizeSlash,
  resolvePackageTcProject,
} from './refactor-shared';
import {
  refactorStrictTsSourceFile,
  type StrictTsKind,
} from './refactor-strict-ts';
import {
  refactorStrictTsExtraSourceFile,
  type StrictTsExtraKind,
} from './refactor-strict-ts-extra';
import { runUnusedExportsRefactor } from './refactor-unused-exports';
import { isRestrictedGovernancePath } from './verify-agent-pr-scope';

const SOURCE_FILE_RE = /\.[cm]?[jt]sx?$/;
const EXCEPTION_PATHS: ReadonlySet<string> = new Set(
  P10_EXCEPTIONS.map((entry) => entry.path)
);

function resolvePackageConfig(pkgDir: string): string | undefined {
  const project = resolvePackageTcProject(pkgDir);
  for (const candidate of [project, 'tsconfig.tc.json', 'tsconfig.json']) {
    if (candidate !== null && existsSync(join(pkgDir, candidate))) {
      return join(pkgDir, candidate);
    }
  }
  return undefined;
}

type CombinedStrictKind = StrictTsKind | StrictTsExtraKind;

const STRICT_KINDS: readonly CombinedStrictKind[] = [
  'require-await',
  'dot-notation',
  'restrict-plus-operands',
  'consistent-type-definitions',
  'no-empty-function',
  'no-invalid-void-type',
  'no-unnecessary-type-arguments',
  'no-unnecessary-type-conversion',
  'no-inferrable-types',
  'prefer-for-of',
  'no-deprecated',
  'no-confusing-void-expression',
];

function addStrictCounts(
  total: Partial<Record<CombinedStrictKind, number>>,
  delta: Readonly<Partial<Record<CombinedStrictKind, number>>>
): void {
  for (const key of STRICT_KINDS) {
    const next = (total[key] ?? 0) + (delta[key] ?? 0);
    if (next > 0) total[key] = next;
  }
}

function isEligibleProgramFile(
  sf: ts.SourceFile,
  rootPrefix: string,
  pkgPrefix: string,
  includeRestricted: boolean
): boolean {
  if (sf.isDeclarationFile) return false;
  const normalized = normalizeSlash(sf.fileName);
  if (!normalized.startsWith(rootPrefix)) return false;
  const rel = normalized.slice(rootPrefix.length);
  if (!rel.startsWith(pkgPrefix) || !SOURCE_FILE_RE.test(rel)) return false;
  if (EXCEPTION_PATHS.has(rel)) return false;
  return includeRestricted || !isRestrictedGovernancePath(rel);
}

export function runStrictTsForPackage(options: {
  readonly root: string;
  readonly pkg: string;
  readonly mode: 'check' | 'write';
  readonly includeRestricted?: boolean;
}): {
  readonly filesChanged: number;
  readonly counts: Readonly<Partial<Record<CombinedStrictKind, number>>>;
} {
  const configPath = resolvePackageConfig(join(options.root, options.pkg));
  if (configPath === undefined) return { filesChanged: 0, counts: {} };
  const parsed = ts.getParsedCommandLineOfConfigFile(
    configPath,
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined }
  );
  if (parsed === undefined || parsed.errors.length > 0) {
    return { filesChanged: 0, counts: {} };
  }
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options: parsed.options,
  });
  const checker = program.getTypeChecker();
  const rootPrefix = `${normalizeSlash(options.root)}/`;
  const pkgPrefix = `${options.pkg}/`;
  const includeRestricted = options.includeRestricted === true;
  let filesChanged = 0;
  const counts: Partial<Record<CombinedStrictKind, number>> = {};
  for (const sf of program.getSourceFiles()) {
    if (!isEligibleProgramFile(sf, rootPrefix, pkgPrefix, includeRestricted)) {
      continue;
    }
    const base = refactorStrictTsSourceFile(sf, checker);
    const out = base.changed
      ? base
      : refactorStrictTsExtraSourceFile(sf, checker);
    if (!out.changed) continue;
    filesChanged += 1;
    addStrictCounts(counts, out.counts);
    if (options.mode === 'write') writeFileSync(sf.fileName, out.text, 'utf8');
  }
  return { filesChanged, counts };
}

function runOxlintFixForPackage(
  root: string,
  pkg: string,
  mode: 'check' | 'write'
): number {
  const pkgDir = join(root, pkg);
  const project = resolvePackageTcProject(pkgDir);
  const local =
    project === null || existsSync(join(pkgDir, 'tsconfig.json'))
      ? null
      : join(pkgDir, 'jsconfig.json');
  if (local !== null) {
    writeFileSync(local, JSON.stringify({ extends: `./${project}` }));
  }
  try {
    const args = [
      '--deny-warnings',
      ...(mode === 'write' ? ['--fix'] : []),
      pkg,
    ];
    const result = spawnSync(join(root, 'node_modules/.bin/oxlint'), args, {
      cwd: root,
      encoding: 'utf8',
    });
    return result.status ?? 1;
  } finally {
    if (local !== null) rmSync(local, { force: true });
  }
}

function formatChangedWithBiome(root: string): number {
  const status = spawnSync(
    'git',
    ['diff', '--name-only', '-z', '--diff-filter=AM'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  const files = (status.stdout ?? '')
    .split('\0')
    .filter((f) => /\.[cm]?[jt]sx?$/.test(f) && existsSync(join(root, f)));
  if (files.length === 0) return 0;
  let exitCode = 0;
  for (let i = 0; i < files.length; i += 200) {
    const chunk = files.slice(i, i + 200);
    const res = spawnSync(
      join(root, 'node_modules/.bin/biome'),
      ['check', '--write', '--no-errors-on-unmatched', ...chunk],
      { cwd: root, encoding: 'utf8' }
    );
    if ((res.status ?? 1) !== 0) exitCode = res.status ?? 1;
  }
  return exitCode;
}

function selectPasses(o: Options): {
  readonly unused: boolean;
  readonly strictTs: boolean;
  readonly oxlint: boolean;
} {
  const explicit =
    o['unused-exports'] === true ||
    o['strict-ts'] === true ||
    o.oxlint === true;
  if (!explicit) return { unused: true, strictTs: true, oxlint: true };
  return {
    unused: o['unused-exports'] === true,
    strictTs: o['strict-ts'] === true,
    oxlint: o.oxlint === true,
  };
}

function unusedPass(
  root: string,
  o: Options,
  mode: 'check' | 'write',
  includeRestricted: boolean
): string | undefined {
  const reportPath = join(root, '.cache/architecture/unused.json');
  if (!existsSync(reportPath)) return undefined;
  const summary = runUnusedExportsRefactor({
    root,
    reportPath,
    mode,
    includeRestricted,
    ...(o.path === undefined ? {} : { pathFilter: o.path }),
  });
  return `unused-exports (${mode}): files=${String(summary.filesChanged)} unexported=${String(summary.unexported)} deleted=${String(summary.deleted)} skipped=${String(summary.skipped)}`;
}

function oxlintPass(
  root: string,
  packages: readonly string[],
  mode: 'check' | 'write'
): string {
  let failed = 0;
  for (const pkg of packages) {
    if (runOxlintFixForPackage(root, pkg, mode) !== 0) failed += 1;
  }
  return `oxlint (${mode}): packages=${String(packages.length)} nonzero=${String(failed)}`;
}

function strictTsPass(
  root: string,
  packages: readonly string[],
  mode: 'check' | 'write',
  includeRestricted: boolean
): string {
  let filesChanged = 0;
  const counts: Partial<Record<CombinedStrictKind, number>> = {};
  for (const pkg of packages) {
    const out = runStrictTsForPackage({
      root,
      pkg,
      mode,
      includeRestricted,
    });
    filesChanged += out.filesChanged;
    addStrictCounts(counts, out.counts);
  }
  return `strict-ts (${mode}): packages=${String(packages.length)} files=${String(filesChanged)} counts=${JSON.stringify(counts)}`;
}

export function fix(o: Options): Report {
  const root = process.cwd();
  const mode = o.write === true ? 'write' : 'check';
  const includeRestricted = o['include-restricted'] === true;
  const passes = selectPasses(o);
  const packages = listWorkspacePackages(root, o.path).filter(
    (pkg) => includeRestricted || !isRestrictedGovernancePath(`${pkg}/`)
  );
  const rows: string[] = [];
  const unusedRow = passes.unused
    ? unusedPass(root, o, mode, includeRestricted)
    : undefined;
  if (unusedRow !== undefined) rows.push(unusedRow);
  if (passes.oxlint) rows.push(oxlintPass(root, packages, mode));
  if (passes.strictTs) {
    rows.push(strictTsPass(root, packages, mode, includeRestricted));
  }
  if (mode === 'write') {
    rows.push(`biome-format: exit=${String(formatChangedWithBiome(root))}`);
  }
  return {
    rows,
    code: 0,
    note:
      mode === 'check'
        ? 'Dry run only. Pass --write to apply deterministic fixes.'
        : 'Applied deterministic fixes. Re-run with --check to confirm idempotency.',
  };
}
