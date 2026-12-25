#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { jsonField, jsonString, requiredString } from '../scripts/json-fields';
import { dependencyNames } from './check-layout';
import type {
  Registry,
  RegistryApp,
  RegistryContext,
  RegistryPackage,
} from './registry';
import {
  CONTEXT_RULES,
  GAME_CONTEXTS,
  REMOVE_AFTER_MOVE,
  RENAMES,
  SPEC_FILES,
} from './registry-inputs';
import { workspaceNodes } from './registry-rules';
import { childDirectories } from './repository';
import { formatSummaryLine, validateRegistry } from './validate-registry';

type Placement = Pick<RegistryContext, 'id' | 'tier'>;
type Owner = 'libs' | 'pkgs';

function placements(owner: Owner) {
  const rules = new Map<string, Placement>();
  for (const rule of CONTEXT_RULES) {
    const names = rule[owner];
    if (!names) continue;
    for (const name of names.split(' ')) {
      assert.ok(!rules.has(name), `Duplicate rule for ${owner}/${name}`);
      rules.set(name, rule);
    }
  }
  return rules;
}

function* manifests(root: string, owner: Owner | 'apps') {
  for (const directory of childDirectories(join(root, owner))) {
    const oldPath = `${owner}/${directory}`;
    const path = join(root, oldPath, 'package.json');
    if (!existsSync(path)) continue;
    const manifest: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const oldName = requiredString(manifest, 'name');
    const game = jsonString(jsonField(manifest, 'game'));
    yield { directory, oldPath, oldName, game };
  }
}

function packageName(owner: Owner, base: string, tier: Placement['tier']) {
  const fallback = owner === 'pkgs' ? base.replaceAll('-root-', '-') : base;
  const newName = RENAMES[owner][base] ?? fallback;
  const notes: string[] = [];
  if ((owner === 'pkgs') !== (tier === 'platform')) notes.push('tier change');
  if (newName !== base) notes.push(`renamed from ${base}`);
  return notes.length ? { newName, note: notes.join('; ') } : { newName };
}

function packageRows(root: string, owner: Owner): RegistryPackage[] {
  const rules = placements(owner);
  const rows: RegistryPackage[] = [];
  for (const { directory, oldPath, oldName, game } of manifests(root, owner)) {
    const base = directory.replace(/-ts$/, '');
    const gameLibrary = game && owner === 'libs';
    const placement = gameLibrary
      ? { tier: 'product' as const, id: 'games' }
      : rules.get(base);
    if (!placement) throw new Error(`Missing placement for ${oldPath}`);
    if (!gameLibrary) rules.delete(base);
    const { tier, id: context } = placement;
    rows.push({
      oldPath,
      oldName,
      tier,
      context,
      ...(game ? { game } : {}),
      ...packageName(owner, base, tier),
    });
  }
  if (rules.size)
    throw new Error(
      `Unused ${owner} placements: ${[...rules.keys()].join(', ')}`
    );
  return rows;
}

function appRows(root: string): RegistryApp[] {
  return Array.from(
    manifests(root, 'apps'),
    ({ directory, oldPath, oldName }) => {
      const newName = RENAMES.apps[directory];
      if (!newName) throw new Error(`Missing new name for ${oldPath}`);
      return { oldPath, oldName, newName };
    }
  );
}

function buildRegistry(root: string): Registry {
  return {
    contexts: [
      ...CONTEXT_RULES.map(({ libs, pkgs, ...context }) => context),
      ...GAME_CONTEXTS,
    ],
    packages: [...packageRows(root, 'libs'), ...packageRows(root, 'pkgs')],
    apps: appRows(root),
    specFiles: SPEC_FILES,
    deleted: [],
    removeAfterMove: REMOVE_AFTER_MOVE,
  };
}

function checkImports(root: string, registry: Registry) {
  const nodes = workspaceNodes(root, registry);
  const byName = new Map(nodes.map((node) => [node.oldName, node]));
  for (const node of nodes) {
    if (node.tier === 'apps') continue;
    for (const name of dependencyNames(node.manifest)) {
      const dependency = byName.get(name);
      if (!dependency && /^@(libs|pkgs)\//.test(name))
        throw new Error(`Unknown dependency ${node.oldPath} -> ${name}`);
      if (
        node.context === 'play' &&
        (dependency?.game || dependency?.context === 'game-catalog')
      )
        throw new Error(`Play imports a game: ${node.oldPath} -> ${name}`);
    }
  }
}

function main(root: string) {
  const registry = buildRegistry(root);
  const names = registry.packages.map((row) => row.newName);
  assert.ok(
    new Set(names).size === names.length,
    'Package names must be unique across tiers'
  );
  const validation = validateRegistry({ repoRoot: root, registry });
  if (!validation.ok)
    throw new Error(validation.errors.map((issue) => issue.message).join('\n'));
  checkImports(root, registry);
  const file = join(
    root,
    'platform/build/workspace-cli-harness/reorg/registry.json'
  );
  const formatted = execFileSync(
    process.execPath,
    ['run', 'biome', 'format', `--stdin-file-path=${file}`],
    { cwd: root, input: JSON.stringify(registry) }
  );
  writeFileSync(file, formatted);
  process.stdout.write(formatSummaryLine(validation.summary) + '\n');
}

if (import.meta.main) main(resolve(process.argv[2] ?? '.'));
