// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  isJsonRecord,
  type JsonRecord,
  jsonField,
  jsonString,
} from '../scripts/json-fields';
import { dependencyNames } from './check-layout';
import {
  appPath,
  normalizePath,
  packagePath,
  type Registry,
  type RegistryContext,
  type RegistryPackage,
  type Tier,
} from './registry';
import { childDirectories } from './repository';

export interface ValidationIssue {
  readonly code: string;
  readonly message: string;
}

export interface WorkspaceNode {
  readonly oldPath: string;
  readonly oldName: string;
  readonly tier: Tier | 'apps';
  readonly context: string | null;
  readonly game: string | null;
  readonly newName: string;
  readonly newFullName: string;
  readonly newPath: string;
  readonly manifest: JsonRecord | null;
}

const KEBAB = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const WORKSPACE_ROOTS = ['apps', 'libs', 'pkgs'];
const LAYERS: ReadonlyMap<string, string> = new Map([
  ['isomorphic', 'shared'],
  ['shared', 'shared'],
  ['server', 'server'],
  ['client', 'client'],
  ['harness', 'harness'],
]);

function issue(code: string, message: string): ValidationIssue {
  return { code, message };
}

function readManifest(directory: string): JsonRecord | null {
  const file = join(directory, 'package.json');
  if (!existsSync(file)) return null;
  const manifest: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return isJsonRecord(manifest) ? manifest : null;
}

export function workspaceNodes(
  root: string,
  registry: Registry
): readonly WorkspaceNode[] {
  const packages = registry.packages.map((row) => ({
    row,
    tier: row.tier,
    context: row.context,
    game: row.game ?? null,
    newPath: packagePath(row),
  }));
  const apps = registry.apps.map((row) => ({
    row,
    tier: 'apps' as const,
    context: null,
    game: null,
    newPath: appPath(row),
  }));
  return [...packages, ...apps].map(({ row, ...placement }) => {
    const oldPath = normalizePath(row.oldPath);
    return {
      ...placement,
      oldPath,
      oldName: row.oldName,
      newName: row.newName,
      newFullName: `@${placement.tier}/${row.newName}`,
      manifest: readManifest(join(root, oldPath)),
    };
  });
}

function manifestIssues(
  root: string,
  { oldPath, oldName, manifest }: WorkspaceNode
): readonly ValidationIssue[] {
  if (!existsSync(join(root, oldPath, 'package.json')))
    return [issue('missing-old-path', `'${oldPath}' missing package.json`)];
  const name = jsonString(jsonField(manifest, 'name'));
  return name === oldName
    ? []
    : [
        issue(
          'manifest-name-mismatch',
          `${oldPath}: oldName '${oldName}' != '${name ?? '<missing>'}'`
        ),
      ];
}

function discoverWorkspaces(root: string): readonly string[] {
  return WORKSPACE_ROOTS.flatMap((top) =>
    childDirectories(join(root, top))
      .map((name) => `${top}/${name}`)
      .filter((path) => existsSync(join(root, path, 'package.json')))
  );
}

export function coverageIssues(
  root: string,
  registry: Registry,
  nodes: readonly WorkspaceNode[]
): readonly ValidationIssue[] {
  const listed = [
    ...nodes.map(({ oldPath }) => oldPath),
    ...(registry.deleted ?? []).map(normalizePath),
  ];
  const counts = new Map<string, number>();
  for (const path of listed) counts.set(path, (counts.get(path) ?? 0) + 1);
  return [
    ...discoverWorkspaces(root)
      .filter((path) => !counts.has(path))
      .map((path) =>
        issue('missing-workspace', `workspace '${path}' missing from registry`)
      ),
    ...[...counts]
      .filter(([, count]) => count > 1)
      .map(([path, count]) =>
        issue('duplicate-old-path', `'${path}' listed ${String(count)} times`)
      ),
    ...nodes.flatMap((node) => manifestIssues(root, node)),
  ];
}

function duplicates(
  nodes: readonly WorkspaceNode[],
  field: 'newFullName' | 'newPath',
  code: string
): readonly ValidationIssue[] {
  const owners = new Map<string, string>();
  const issues: ValidationIssue[] = [];
  for (const node of nodes) {
    const key = node[field].toLowerCase();
    const owner = owners.get(key);
    if (owner === undefined) owners.set(key, node.oldPath);
    else
      issues.push(issue(code, `'${node[field]}' (${owner}, ${node.oldPath})`));
  }
  return issues;
}

export function uniquenessIssues(
  nodes: readonly WorkspaceNode[]
): readonly ValidationIssue[] {
  return [
    ...duplicates(nodes, 'newFullName', 'duplicate-new-name'),
    ...duplicates(nodes, 'newPath', 'duplicate-new-path'),
  ];
}

function gameFieldIssues(row: RegistryPackage): readonly ValidationIssue[] {
  const { oldPath, game, tier, context } = row;
  if (!game)
    return context === 'games'
      ? [issue('missing-game-field', `${oldPath}: context 'games' needs game`)]
      : [];
  const placed = tier === 'product' && context === 'games';
  return [
    ...(placed
      ? []
      : [
          issue(
            'invalid-game-row',
            `${oldPath}: game '${game}' needs product/games`
          ),
        ]),
    ...(KEBAB.test(game)
      ? []
      : [
          issue(
            'invalid-game-name',
            `${oldPath}: game '${game}' not kebab-case`
          ),
        ]),
  ];
}

function placementIssues(
  row: RegistryPackage,
  contexts: ReadonlyMap<string, RegistryContext>
): readonly ValidationIssue[] {
  const context = contexts.get(row.context);
  if (context === undefined)
    return [
      issue(
        'unknown-context',
        `${row.oldPath}: unknown context '${row.context}'`
      ),
    ];
  return context.tier === row.tier
    ? []
    : [
        issue(
          'context-tier-mismatch',
          `${row.oldPath}: tier '${row.tier}' != '${context.tier}'`
        ),
      ];
}

export function contextIssues({
  contexts,
  packages,
}: Registry): readonly ValidationIssue[] {
  const byId = new Map(contexts.map((context) => [context.id, context]));
  const ids = contexts.map(({ id }) => id.toLowerCase());
  return [
    ...contexts
      .filter(({ id }, index) => ids.indexOf(id.toLowerCase()) !== index)
      .map(({ id }) => issue('duplicate-context', `duplicate context '${id}'`)),
    ...packages.flatMap((row) => [
      ...placementIssues(row, byId),
      ...gameFieldIssues(row),
    ]),
  ];
}

function layerIssues(node: WorkspaceNode): readonly ValidationIssue[] {
  const { manifest, newName, oldPath, tier } = node;
  if (tier === 'apps' || manifest === null) return [];
  const category = jsonString(manifest['category']) ?? '';
  const layer = LAYERS.get(category);
  if (layer === undefined)
    return [
      issue(
        'invalid-manifest-category',
        `${oldPath}: bad category '${category}'`
      ),
    ];
  const language = jsonString(manifest['language']) || 'typescript';
  const suffix =
    language === 'typescript' ? `-${layer}` : `-${layer}-${language}`;
  return newName.endsWith(suffix)
    ? []
    : [
        issue(
          'invalid-layer-suffix',
          `${oldPath}: '${newName}' must end '${suffix}'`
        ),
      ];
}

export function namingIssues(
  nodes: readonly WorkspaceNode[]
): readonly ValidationIssue[] {
  return nodes.flatMap((node) => {
    const { newName, oldPath } = node;
    const kebab = KEBAB.test(newName)
      ? []
      : [issue('invalid-new-name', `${oldPath}: '${newName}' not kebab-case`)];
    const suffix = newName.endsWith('-ts')
      ? [issue('forbidden-ts-suffix', `${oldPath}: '${newName}' ends in '-ts'`)]
      : [];
    return [...kebab, ...suffix, ...layerIssues(node)];
  });
}

export function namingWarnings(
  nodes: readonly WorkspaceNode[]
): readonly ValidationIssue[] {
  return nodes
    .filter(({ newName }) => newName.includes('-root-'))
    .map(({ newName, oldPath }) =>
      issue('root-in-name', `${oldPath}: '${newName}' contains '-root-'`)
    );
}

function tierIssues(
  from: WorkspaceNode,
  to: WorkspaceNode
): readonly ValidationIssue[] {
  if (from.tier === 'platform' && to.tier === 'product')
    return [
      issue(
        'tier-violation',
        `platform/${from.newName} -> product/${to.newName}`
      ),
    ];
  return to.tier === 'apps' && from.tier !== 'apps'
    ? [
        issue(
          'tier-violation',
          `${from.tier}/${from.newName} -> apps/${to.newName}`
        ),
      ]
    : [];
}

function gameIssues(
  from: WorkspaceNode,
  to: WorkspaceNode
): readonly ValidationIssue[] {
  if (from.game === null) return [];
  const otherGame = to.game !== null && to.game !== from.game;
  return otherGame || to.context === 'game-catalog'
    ? [issue('games-violation', `${from.newPath} -> ${to.newPath}`)]
    : [];
}

export function dependencyIssues(
  nodes: readonly WorkspaceNode[]
): readonly ValidationIssue[] {
  const byOldName = new Map(nodes.map((node) => [node.oldName, node]));
  return nodes.flatMap((from) =>
    dependencyNames(from.manifest).flatMap((name) => {
      const to = byOldName.get(name);
      return to === undefined
        ? []
        : [...tierIssues(from, to), ...gameIssues(from, to)];
    })
  );
}
