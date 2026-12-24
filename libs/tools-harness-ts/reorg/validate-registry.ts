#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  normalizePath,
  type Registry,
  readRegistry,
  specSources,
} from './registry';
import {
  contextIssues,
  coverageIssues,
  dependencyIssues,
  namingIssues,
  namingWarnings,
  uniquenessIssues,
  type ValidationIssue,
  workspaceNodes,
} from './registry-rules';
import { childDirectories, isDirectory, repositoryRoot } from './repository';

type SummaryField =
  | 'contexts'
  | 'packages'
  | 'apps'
  | 'specFiles'
  | 'deleted'
  | 'errors'
  | 'warnings';
export type ValidationSummary = Readonly<Record<SummaryField, number>>;

export interface ValidationResult {
  readonly ok: boolean;
  readonly summary: ValidationSummary;
  readonly errors: readonly ValidationIssue[];
  readonly warnings: readonly ValidationIssue[];
}

function specOwners(registry: Registry): ReadonlyMap<string, string[]> {
  const claims = [
    ...registry.contexts.flatMap((context) =>
      specSources(context).map((path) => ({
        path,
        owner: `context:${context.id}`,
      }))
    ),
    ...(registry.deleted ?? [])
      .map(normalizePath)
      .filter((path) => path.startsWith('specs/'))
      .map((path) => ({ path, owner: 'deleted' })),
  ];
  const owners = new Map<string, string[]>();
  for (const { path, owner } of claims)
    owners.set(path, [...(owners.get(path) ?? []), owner]);
  return owners;
}

function specFileIssues(
  root: string,
  registry: Registry
): readonly ValidationIssue[] {
  return (registry.specFiles ?? []).flatMap(({ from, to }) => {
    const path = normalizePath(from);
    const missing = existsSync(join(root, path))
      ? []
      : [
          {
            code: 'missing-spec-file',
            message: `specFiles.from '${path}' missing`,
          },
        ];
    const empty =
      normalizePath(to) === ''
        ? [
            {
              code: 'invalid-spec-file',
              message: `specFiles '${path}' has empty 'to'`,
            },
          ]
        : [];
    return [...missing, ...empty];
  });
}

function specIssues(
  root: string,
  registry: Registry
): readonly ValidationIssue[] {
  const owners = specOwners(registry);
  const movedDirectories = new Set(
    (registry.specFiles ?? []).map(({ from }) => normalizePath(from))
  );
  return [
    ...registry.contexts.flatMap((context) =>
      specSources(context)
        .filter((path) => !isDirectory(join(root, path)))
        .map((path) => ({
          code: 'missing-specs-from',
          message: `context '${context.id}': missing '${path}'`,
        }))
    ),
    ...[...owners]
      .filter(([, claims]) => claims.length > 1)
      .map(([path, claims]) => ({
        code: 'duplicate-spec-dir',
        message: `'${path}' claimed by ${claims.join(', ')}`,
      })),
    ...childDirectories(join(root, 'specs'))
      .map((name) => `specs/${name}`)
      .filter((path) => !owners.has(path) && !movedDirectories.has(path))
      .map((path) => ({
        code: 'unclaimed-spec-dir',
        message: `'${path}' is unclaimed`,
      })),
    ...specFileIssues(root, registry),
  ];
}

export function validateRegistry(options: {
  readonly repoRoot: string;
  readonly registry: Registry;
}): ValidationResult {
  const { repoRoot, registry } = options;
  const nodes = workspaceNodes(repoRoot, registry);
  const errors = [
    ...coverageIssues(repoRoot, registry, nodes),
    ...uniquenessIssues(nodes),
    ...contextIssues(registry),
    ...namingIssues(nodes),
    ...dependencyIssues(nodes),
    ...specIssues(repoRoot, registry),
  ];
  const warnings = namingWarnings(nodes);
  return {
    ok: errors.length === 0,
    summary: {
      contexts: registry.contexts.length,
      packages: registry.packages.length,
      apps: registry.apps.length,
      specFiles: registry.specFiles?.length ?? 0,
      deleted: registry.deleted?.length ?? 0,
      errors: errors.length,
      warnings: warnings.length,
    },
    errors,
    warnings,
  };
}

export function formatSummaryLine(summary: ValidationSummary): string {
  const counts = Object.entries(summary).map(
    ([name, count]) => `${name}=${String(count)}`
  );
  return `summary: ${counts.join(' ')}`;
}

function formatIssues(
  label: string,
  issues: readonly ValidationIssue[]
): string {
  return issues
    .map(({ code, message }) => `${label} [${code}] ${message}\n`)
    .join('');
}

function main(): void {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      json: { type: 'boolean' },
      registry: { type: 'string' },
      root: { type: 'string' },
    },
    strict: true,
  });
  const repoRoot = values.root
    ? resolve(values.root)
    : repositoryRoot(process.cwd());
  const registry = readRegistry(
    values.registry
      ? resolve(values.registry)
      : join(import.meta.dirname, 'registry.json')
  );
  const validation = validateRegistry({ repoRoot, registry });
  process.stdout.write(
    values.json
      ? `${JSON.stringify(validation, null, 2)}\n`
      : formatIssues('WARN ', validation.warnings) +
          formatIssues('ERROR', validation.errors) +
          `${formatSummaryLine(validation.summary)}\n`
  );
  if (!validation.ok) process.exitCode = 1;
}

if (import.meta.main) main();
