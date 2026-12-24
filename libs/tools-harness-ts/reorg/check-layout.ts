// @io-wall-ok filesystem
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { jsonField, jsonRecordField, jsonString } from '../scripts/json-fields';
import { type CheckResult, result, resultOf } from './check-result';
import { OLD_ROOTS } from './leftovers';
import type { Registry, Tier } from './registry';
import { childDirectories, isDirectory, listFiles } from './repository';

export interface DiskManifest {
  readonly relDir: string;
  readonly tier: 'apps' | Tier;
  readonly context: string | null;
  readonly game: string | null;
  readonly dirName: string;
  readonly name: string | null;
  readonly deps: readonly string[];
}

type Placement = Pick<DiskManifest, 'tier' | 'context' | 'game'>;

const GAMES_DIRECTORY = 'product/games';
const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
];

export function dependencyNames(manifest: unknown): readonly string[] {
  const names = DEPENDENCY_FIELDS.flatMap((field) =>
    Object.keys(jsonRecordField(manifest, field) ?? {})
  );
  return [...new Set(names)].sort();
}

function visibleDirectories(directory: string): readonly string[] {
  return childDirectories(directory).filter((name) => !name.startsWith('.'));
}

export function checkOldDirsRemoved(root: string): CheckResult {
  const errors = OLD_ROOTS.flatMap((directory) => {
    const count = listFiles(root, '--', directory).length;
    return count === 0 ? [] : [`${directory}/: ${String(count)} tracked files`];
  });
  return resultOf(
    'old-dirs-removed',
    errors,
    'old dirs not tracked',
    `${String(errors.length)} old dirs still tracked`
  );
}

function hasManifest(root: string, directory: string): boolean {
  return existsSync(join(root, directory, 'package.json'));
}

function packagesIn(
  root: string,
  parent: string,
  placement: Placement
): readonly DiskManifest[] {
  return visibleDirectories(join(root, parent))
    .map((dirName) => ({ dirName, relDir: `${parent}/${dirName}` }))
    .filter(({ relDir }) => hasManifest(root, relDir))
    .map(({ dirName, relDir }) => {
      const manifest: unknown = JSON.parse(
        readFileSync(join(root, relDir, 'package.json'), 'utf8')
      );
      return {
        ...placement,
        relDir,
        dirName,
        name: jsonString(jsonField(manifest, 'name')) ?? null,
        deps: dependencyNames(manifest),
      };
    });
}

function packageParents(
  root: string
): readonly (Placement & { readonly parent: string })[] {
  const contexts = (['platform', 'product'] as const).flatMap((tier) =>
    visibleDirectories(join(root, tier)).map((context) => ({
      parent: `${tier}/${context}`,
      tier,
      context,
      game: null,
    }))
  );
  const games = visibleDirectories(join(root, GAMES_DIRECTORY)).map((game) => ({
    parent: `${GAMES_DIRECTORY}/${game}`,
    tier: 'product' as const,
    context: 'games',
    game,
  }));
  return [
    { parent: 'apps', tier: 'apps', context: null, game: null },
    ...contexts.filter(({ parent }) => parent !== GAMES_DIRECTORY),
    ...games,
  ];
}

export function scanNewLayoutManifests(root: string): {
  readonly manifests: readonly DiskManifest[];
  readonly misplaced: readonly string[];
} {
  const parents = packageParents(root);
  const containers = [
    'platform',
    'product',
    GAMES_DIRECTORY,
    ...parents.map(({ parent }) => parent),
  ];
  return {
    manifests: parents.flatMap(({ parent, ...placement }) =>
      packagesIn(root, parent, placement)
    ),
    misplaced: containers
      .filter((directory) => hasManifest(root, directory))
      .map((directory) => `${directory}/package.json`),
  };
}

export function checkManifestLayout(root: string): CheckResult {
  const { manifests, misplaced } = scanNewLayoutManifests(root);
  const misnamed = manifests.flatMap(({ tier, dirName, relDir, name }) => {
    const expected = `@${tier}/${dirName}`;
    return name === expected
      ? []
      : [`${relDir}: '${name ?? '<missing>'}' != '${expected}'`];
  });
  const errors = [...misplaced, ...misnamed];
  if (manifests.length === 0 && errors.length === 0)
    errors.push('no manifests found');
  return resultOf(
    'manifest-layout',
    errors,
    `${String(manifests.length)} manifests valid`,
    `${String(errors.length)} layout errors`
  );
}

function gameFolderErrors(root: string, registry: Registry): readonly string[] {
  const games = new Set(
    registry.contexts.filter(({ game }) => game).map(({ id }) => id)
  );
  const directory = join(root, GAMES_DIRECTORY);
  if (!isDirectory(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .filter(({ name }) => !name.startsWith('.'))
    .filter((entry) => !entry.isDirectory() || !games.has(entry.name))
    .map((entry) => `${GAMES_DIRECTORY}/${entry.name}: not a registered game`)
    .sort();
}

function contextFolderErrors(
  root: string,
  tier: Tier,
  registry: Registry
): readonly string[] {
  const contexts = new Set(
    registry.contexts
      .filter((context) => context.tier === tier && !context.game)
      .map(({ id }) => id)
  );
  return visibleDirectories(join(root, tier))
    .filter((name) => !contexts.has(name))
    .map((name) => `${tier}/${name}: not a registered ${tier} context`);
}

export function checkContextDirs(
  root: string,
  registry: Registry | null
): CheckResult {
  if (!registry)
    return result('context-dirs', 'FAIL', 'registry.json not found');
  const errors = [
    ...contextFolderErrors(root, 'product', registry),
    ...contextFolderErrors(root, 'platform', registry),
    ...gameFolderErrors(root, registry),
  ];
  return resultOf(
    'context-dirs',
    errors,
    'every folder is a registered context',
    `${String(errors.length)} context dir errors`
  );
}

function tierError(from: DiskManifest, to: DiskManifest): readonly string[] {
  if (from.tier === 'platform' && to.tier === 'product')
    return [`platform/${from.dirName} -> product/${to.dirName}`];
  return to.tier === 'apps' && from.tier !== 'apps'
    ? [`${from.tier}/${from.dirName} -> apps/${to.dirName}`]
    : [];
}

function gameError(from: DiskManifest, to: DiskManifest): readonly string[] {
  if (!from.game) return [];
  const otherGame = to.game !== null && to.game !== from.game;
  return otherGame || to.context === 'game-catalog'
    ? [`${from.relDir} -> ${to.relDir}`]
    : [];
}

export function evaluateTierAndGames(manifests: readonly DiskManifest[]): {
  readonly tierErrors: readonly string[];
  readonly gamesErrors: readonly string[];
} {
  const byName = new Map(manifests.map((entry) => [entry.name, entry]));
  const edges = manifests.flatMap((from) =>
    from.deps.flatMap((name) => {
      const to = byName.get(name);
      return to === undefined ? [] : [{ from, to }];
    })
  );
  return {
    tierErrors: edges.flatMap(({ from, to }) => tierError(from, to)),
    gamesErrors: edges.flatMap(({ from, to }) => gameError(from, to)),
  };
}
