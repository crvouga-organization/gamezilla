import { expect, test } from 'bun:test';
import { readFileSync, realpathSync } from 'node:fs';
import { join, relative } from 'node:path';
import { present } from '@platform/assert-shared/present';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceOwner,
} from '@platform/fs-server/workspaces';
import { slashPath } from '@platform/os-shared/slash-path';
import { build, type Plugin } from 'vite';
import type * as framework from './isolated-game-framework';

const CLIENT = realpathSync(join(import.meta.dir, '..'));
const ROOT = realpathSync(findWorkspaceRoot(import.meta.dir));
const WORKSPACES = readWorkspaces(ROOT);
const ownerOf = workspaceOwner(WORKSPACES, ROOT);

type OwnerManifest = {
  readonly name: string;
  readonly game?: string;
  readonly gameRegistry?: boolean;
};

function isOwnerManifest(value: unknown): value is OwnerManifest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    typeof value.name === 'string' &&
    (!('game' in value) || typeof value.game === 'string') &&
    (!('gameRegistry' in value) || typeof value.gameRegistry === 'boolean')
  );
}

function readOwnerManifest(path: string): OwnerManifest {
  const json: unknown = JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
  if (!isOwnerManifest(json)) {
    throw new Error(
      `${path} must declare a string name, an optional string game and an optional boolean gameRegistry`
    );
  }
  return json;
}

function withoutProductionGames(): Plugin {
  const owners = new Map<string, string>();
  for (const workspace of WORKSPACES) {
    const path = join(workspace.path, 'package.json');
    const owner = readOwnerManifest(path);
    if (owner.game !== undefined || owner.gameRegistry === true)
      owners.set(workspace.path, owner.name);
  }
  return {
    name: 'no-production-game-sources',
    enforce: 'pre',
    load(id) {
      if (id.startsWith('\0')) return;
      const [modulePath = id] = id.split('?');
      const path = slashPath(relative(ROOT, realpathSync(modulePath)));
      const directory = ownerOf(path)?.path;
      if (directory === undefined) return;
      const owner = owners.get(directory);
      if (path === 'apps/client/tests/isolated-game-framework.ts') return;
      if (owner !== undefined)
        throw new Error(`ISOLATED_CLIENT_FORBIDDEN_GAME: ${owner}`);
    },
  };
}

async function isolatedBuild(entry: string) {
  return build({
    configFile: join(CLIENT, 'vite.config.mts'),
    plugins: [withoutProductionGames()],
    logLevel: 'silent',
    build: {
      write: false,
      rollupOptions: {
        input: entry,
        preserveEntrySignatures: 'strict',
      },
    },
  });
}

// regression: personal-stats-isolated-client-build
test('the shared game screens compile with the production web toolchain and no game plugins', async () => {
  const result = await isolatedBuild(
    join(import.meta.dir, 'isolated-game-framework.ts')
  );
  expect(Array.isArray(result)).toBe(false);
  if (Array.isArray(result) || 'close' in result)
    throw new Error('The isolated build must produce one completed bundle');
  expect(result.output.map((file) => file.fileName)).not.toContain(
    'offline-play.js'
  );
  const chunks = result.output.filter((output) => output.type === 'chunk');
  const modules = chunks.flatMap((chunk) => Object.keys(chunk.modules));
  // regression: workspace-resolver-windows-backslash-ids
  expect(
    modules.filter((id) => id.includes('\\')),
    'module ids are `/`-separated on every OS'
  ).toEqual([]);
  for (const screen of [
    '/product/play/game-menu-client/src/space-modes.tsx',
    '/product/play/game-session-client/src/game-session-screen.tsx',
    '/product/play/game-session-client/src/game-history.tsx',
    '/product/play/game-matchmaking-client/src/multiplayer-screen.tsx',
    '/product/play/game-puzzle-client/src/puzzle-feed-play-screen.tsx',
    '/product/play/game-puzzle-client/src/puzzle-review-screen.tsx',
    '/product/play/game-puzzle-client/src/puzzle-stats-screen.tsx',
  ])
    expect(
      modules.some((id) => id.endsWith(screen)),
      screen
    ).toBe(true);
  const api: Record<keyof typeof framework, true> = {
    SPACE_MODE_DEFINITIONS: true,
    defineGameClient: true,
    games: true,
  };
  expect(chunks.find((chunk) => chunk.isEntry)?.exports.toSorted()).toEqual(
    Object.keys(api).sort()
  );
}, 120_000);

test('the production web build rejects a game implementation without going through a registry', async () => {
  const manifest = present(
    WORKSPACES.map(({ path }) => join(path, 'package.json'))
      .sort()
      .find((path) => readOwnerManifest(path).game !== undefined),
    'a game package manifest'
  );
  const directory = join(ROOT, manifest, '..');
  const source = present(
    [...new Bun.Glob('src/*.{ts,tsx}').scanSync(directory)]
      .sort()
      .find((path) => !path.endsWith('.d.ts')),
    'a game source module'
  );
  await expect(isolatedBuild(join(directory, source))).rejects.toThrow(
    'ISOLATED_CLIENT_FORBIDDEN_GAME:'
  );
}, 120_000);

test('the production web build rejects a concrete registry before tree-shaking', async () => {
  await expect(
    isolatedBuild(
      join(
        ROOT,
        'product/game-catalog/game-plugins-client/src/game-plugins.client.ts'
      )
    )
  ).rejects.toThrow(
    'ISOLATED_CLIENT_FORBIDDEN_GAME: @product/game-plugins-client'
  );
}, 120_000);

test('a fresh web visit can reveal the lobby before downloading the local database modules', async () => {
  const result = await build({
    configFile: join(CLIENT, 'vite.config.mts'),
    logLevel: 'silent',
    build: { write: false },
  });
  if (Array.isArray(result) || 'close' in result)
    throw new Error('Expected one web bundle');
  const index = result.output.find(
    (output) => output.fileName === 'index.html'
  );
  if (index?.type !== 'asset' || typeof index.source !== 'string')
    throw new Error('Missing web entry');
  const page = new DOMParser().parseFromString(index.source, 'text/html');
  const opening = page
    .querySelector('meta[name="opening-stages"]')
    ?.getAttribute('content');
  const returning = page
    .querySelector('meta[name="staged:returning"]')
    ?.getAttribute('content');
  expect(opening).toContain('/assets/opening-');
  for (const module of ['app-subs-boot', 'create-local-sync-engine']) {
    expect(opening).not.toContain('/assets/' + module + '-');
    expect(returning).toContain('/assets/' + module + '-');
    expect(
      page.querySelector(
        `link[rel="modulepreload"][href^="/assets/${module}-"]`
      )
    ).toBeNull();
  }
}, 120_000);
