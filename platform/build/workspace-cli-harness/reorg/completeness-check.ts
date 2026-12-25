#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { slashPath } from '@platform/os-shared/slash-path';
import {
  checkGitignoreBaseline,
  checkGitRenames,
  writeIgnoreBaseline,
} from './check-git';
import {
  checkContextDirs,
  checkManifestLayout,
  checkOldDirsRemoved,
  evaluateTierAndGames,
  scanNewLayoutManifests,
} from './check-layout';
import { checkOldReferences, compareStoredNameLists } from './check-references';
import { type CheckResult, result, resultOf } from './check-result';
import { allowanceMatcher, readAllowances } from './manual-allow';
import { isRegistry, type Registry, readRegistry } from './registry';
import { listFiles, repositoryRoot } from './repository';

interface Context {
  readonly root: string;
  readonly registry: Registry | null;
  readonly registryPath: string | null;
  readonly flags: Flags;
  readonly explicit: boolean;
}

type Check = (context: Context, name: string) => CheckResult;

function options() {
  return parseArgs({
    args: process.argv.slice(2),
    options: {
      root: { type: 'string' },
      registry: { type: 'string' },
      base: { type: 'string' },
      only: { type: 'string', multiple: true },
      'ignore-baseline': { type: 'string' },
      'write-ignore-baseline': { type: 'string' },
      'stored-before': { type: 'string' },
      'stored-after': { type: 'string' },
    },
    strict: true,
  }).values;
}

type Flags = ReturnType<typeof options>;

function holdsRegistry(path: string): boolean {
  try {
    return isRegistry(JSON.parse(readFileSync(path, 'utf8')));
  } catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
}

export function findRegistryPath(root: string): string | null {
  const beside = slashPath(
    relative(root, join(import.meta.dirname, 'registry.json'))
  );
  const tracked = listFiles(root, '--', ':(glob)**/reorg/registry.json');
  const candidates = beside.startsWith('../') ? tracked : [beside, ...tracked];
  return (
    candidates.find(
      (path) => existsSync(join(root, path)) && holdsRegistry(join(root, path))
    ) ?? null
  );
}

function missingFlag(
  { explicit }: Context,
  name: string,
  flags: string
): CheckResult {
  return result(name, explicit ? 'FAIL' : 'SKIP', `${flags} not provided`);
}

function dependencyRule(
  errorsOf: keyof ReturnType<typeof evaluateTierAndGames>
): Check {
  return ({ root }, name) => {
    const { manifests } = scanNewLayoutManifests(root);
    const errors = evaluateTierAndGames(manifests)[errorsOf];
    return resultOf(
      name,
      errors,
      `no ${name} violations`,
      `${String(errors.length)} ${name} violations`
    );
  };
}

const CHECKS: ReadonlyMap<string, Check> = new Map<string, Check>([
  [
    'old-references',
    ({ root, registry, registryPath }) => {
      const directory = registryPath === null ? null : dirname(registryPath);
      const isAllowed = allowanceMatcher(
        directory === null
          ? []
          : readAllowances(join(root, directory, 'manual-allow.json'))
      );
      return checkOldReferences(root, registry, { registryPath, isAllowed });
    },
  ],
  ['old-dirs-removed', ({ root }) => checkOldDirsRemoved(root)],
  ['manifest-layout', ({ root }) => checkManifestLayout(root)],
  ['context-dirs', ({ root, registry }) => checkContextDirs(root, registry)],
  ['tier-rule', dependencyRule('tierErrors')],
  ['games-rule', dependencyRule('gamesErrors')],
  [
    'git-renames',
    (context, name) => {
      const { root, registry, flags } = context;
      return flags.base
        ? checkGitRenames(root, flags.base, registry)
        : missingFlag(context, name, '--base');
    },
  ],
  [
    'gitignore',
    (context, name) => {
      const { root, registry, flags } = context;
      const file = flags['ignore-baseline'];
      return file
        ? checkGitignoreBaseline(root, resolve(file), registry)
        : missingFlag(context, name, '--ignore-baseline');
    },
  ],
  [
    'stored-names',
    (context, name) => {
      const before = context.flags['stored-before'];
      const after = context.flags['stored-after'];
      return before && after
        ? compareStoredNameLists(
            readFileSync(resolve(before), 'utf8'),
            readFileSync(resolve(after), 'utf8')
          )
        : missingFlag(context, name, '--stored-before/--stored-after');
    },
  ],
]);

function selectedChecks({ only = [] }: Flags): readonly [string, Check][] {
  const names = only.flatMap((list) => list.split(',')).filter(Boolean);
  for (const name of names) {
    if (!CHECKS.has(name)) throw new Error(`Unknown check '${name}'`);
  }
  return [...CHECKS].filter(
    ([name]) => names.length === 0 || names.includes(name)
  );
}

function main(): void {
  const flags = options();
  const root = flags.root ? resolve(flags.root) : repositoryRoot(process.cwd());
  const baseline = flags['write-ignore-baseline'];
  if (baseline) {
    const count = writeIgnoreBaseline(root, resolve(baseline));
    process.stdout.write(
      `wrote ${String(count)} ignored paths to ${baseline}\n`
    );
    return;
  }
  const registryPath = findRegistryPath(root);
  const registryFile = flags.registry
    ? resolve(flags.registry)
    : registryPath && join(root, registryPath);
  const context: Context = {
    root,
    registry: registryFile ? readRegistry(registryFile) : null,
    registryPath,
    flags,
    explicit: flags.only !== undefined,
  };
  for (const [name, check] of selectedChecks(flags)) {
    const { status, summary, details } = check(context, name);
    process.stdout.write(`${status.padEnd(4)} ${name}: ${summary}\n`);
    for (const line of details) process.stdout.write(`  ${line}\n`);
    if (status === 'FAIL') process.exitCode = 1;
  }
}

if (import.meta.main) main();
