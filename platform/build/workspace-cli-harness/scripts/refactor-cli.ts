#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import type { Options, Report } from './agent-output';
import { bunLintArgs } from './lint-package-runners';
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

function addStrictCounts(
  total: Partial<Record<StrictTsKind, number>>,
  delta: Readonly<Partial<Record<StrictTsKind, number>>>
): void {
  for (const key of [
    'require-await',
    'dot-notation',
    'restrict-plus-operands',
    'consistent-type-definitions',
    'no-empty-function',
  ] as const) {
    total[key] = (total[key] ?? 0) + (delta[key] ?? 0);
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
  readonly counts: Readonly<Partial<Record<StrictTsKind, number>>>;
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
  const counts: Partial<Record<StrictTsKind, number>> = {};
  for (const sf of program.getSourceFiles()) {
    if (!isEligibleProgramFile(sf, rootPrefix, pkgPrefix, includeRestricted)) {
      continue;
    }
    const out = refactorStrictTsSourceFile(sf, checker);
    if (!out.changed) continue;
    filesChanged += 1;
    addStrictCounts(counts, out.counts);
    if (options.mode === 'write') writeFileSync(sf.fileName, out.text, 'utf8');
  }
  return { filesChanged, counts };
}

function runLintFixForPackage(
  root: string,
  pkg: string,
  mode: 'check' | 'write'
): number {
  const project = resolvePackageTcProject(join(root, pkg));
  const args = bunLintArgs(pkg, project, [pkg], mode === 'write');
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
  });
  return result.status ?? 1;
}

function formatChangedWithBiome(root: string): number {
  if (!existsSync(join(root, '.git'))) return 0;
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
  readonly lint: boolean;
} {
  const lint = o.lint === true || o.oxlint === true;
  const explicit =
    o['unused-exports'] === true || o['strict-ts'] === true || lint;
  if (!explicit) return { unused: true, strictTs: true, lint: true };
  return {
    unused: o['unused-exports'] === true,
    strictTs: o['strict-ts'] === true,
    lint,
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

function lintPass(
  root: string,
  packages: readonly string[],
  mode: 'check' | 'write'
): string {
  let failed = 0;
  for (const pkg of packages) {
    if (runLintFixForPackage(root, pkg, mode) !== 0) failed += 1;
  }
  return `bun lint (${mode}): packages=${String(packages.length)} nonzero=${String(failed)}`;
}

function strictTsPass(
  root: string,
  packages: readonly string[],
  mode: 'check' | 'write',
  includeRestricted: boolean
): string {
  let filesChanged = 0;
  const counts: Partial<Record<StrictTsKind, number>> = {};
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
  if (passes.lint) rows.push(lintPass(root, packages, mode));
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
