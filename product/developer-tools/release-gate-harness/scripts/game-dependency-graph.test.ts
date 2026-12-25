import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import {
  optionalOf,
  requireBoolean,
  requireRecord,
  requireString,
  requireStringRecord,
} from '@platform/workspace-cli-harness/checked-json';
import { gameApiViolations } from '@platform/workspace-cli-harness/package-boundaries';
import { gameViolations } from '@platform/workspace-cli-harness/package-game-rules';
import { workspaceDirectories } from '@platform/workspace-cli-harness/workspace-globs';
import { forbiddenGamePaths, type GamePackage } from './game-dependency-graph';

const ROOT = join(import.meta.dir, '../../../..');

function gamePackageOf(file: string): GamePackage {
  const record = requireRecord(
    JSON.parse(readFileSync(join(ROOT, file), 'utf8')),
    file
  );
  return {
    name: requireString(record['name'], `${file} name`),
    game: optionalOf(record['game'], (game) =>
      requireString(game, `${file} game`)
    ),
    gameRegistry: optionalOf(record['gameRegistry'], (flag) =>
      requireBoolean(flag, `${file} gameRegistry`)
    ),
    dependencies: optionalOf(record['dependencies'], (deps) =>
      requireStringRecord(deps, `${file} dependencies`)
    ),
    devDependencies: optionalOf(record['devDependencies'], (deps) =>
      requireStringRecord(deps, `${file} devDependencies`)
    ),
  };
}

function workspaceManifests(): ReadonlyMap<string, GamePackage> {
  const manifests = workspaceDirectories(ROOT).map((dir) =>
    gamePackageOf(`${dir}/package.json`)
  );
  return new Map(manifests.map((manifest) => [manifest.name, manifest]));
}

test('every framework package and each independent game has no forbidden transitive dependency', () => {
  const workspace = workspaceManifests();
  expect(workspace.size).toBeGreaterThan(0);
  const paths = [...workspace.values()].flatMap((manifest) =>
    forbiddenGamePaths(manifest, workspace)
  );
  expect(paths).toEqual([]);
});

test('an intermediary or a cycle cannot conceal a concrete game or registry', () => {
  const framework: GamePackage = {
    name: '@product/framework-shared',
    dependencies: { '@product/helper-shared': 'workspace:*' },
  };
  const helper: GamePackage = {
    name: '@product/helper-shared',
    devDependencies: {
      [framework.name]: 'workspace:*',
      '@platform/engine-shared': 'workspace:*',
      '@product/registry-shared': 'workspace:*',
    },
  };
  const engine: GamePackage = {
    name: '@platform/engine-shared',
    game: 'reference',
  };
  const registry: GamePackage = {
    name: '@product/registry-shared',
    gameRegistry: true,
  };
  const workspace = new Map(
    [framework, helper, engine, registry].map((manifest) => [
      manifest.name,
      manifest,
    ])
  );
  expect(forbiddenGamePaths(framework, workspace)).toEqual([
    [framework.name, helper.name, engine.name],
    [framework.name, helper.name, registry.name],
  ]);
  expect(forbiddenGamePaths(registry, workspace)).toEqual([]);
});

// regression: concrete-engine-game-ownership
test('a concrete engine cannot omit its ownership to pass framework boundaries', () => {
  const workspace = workspaceManifests();
  const engine = present(
    workspace.get('@product/chess-rules-shared'),
    "workspace.get('@product/chess-rules-shared')"
  );
  const { game: _game, ...unowned } = engine;
  expect(engine.game).toBe('chess');
  expect(gameViolations(unowned, workspace)).toContain(
    '@product/chess-rules-shared is named for the game chess; declare "game": "chess"'
  );
  expect(
    gameViolations(
      {
        name: '@product/framework-shared',
        dependencies: { [engine.name]: 'workspace:*' },
      },
      workspace
    )
  ).toHaveLength(1);
});

test('a framework API cannot evade independence by declaring itself a registry', () => {
  expect(
    gameApiViolations(
      {
        name: '@product/framework-shared',
        gameApi: ['contract'],
        gameRegistry: true,
      },
      {
        workspace: new Map(),
        modules: new Set(['contract']),
        sources: [],
      }
    )
  ).toEqual([
    '@product/framework-shared offers a game API and composes concrete games: framework contracts must receive games through ports, never a registry',
  ]);
});
