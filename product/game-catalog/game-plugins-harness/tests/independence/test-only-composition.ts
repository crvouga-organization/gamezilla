import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
} from '@platform/fs-server/workspaces';
import { plugin } from 'bun';
import { readPackageManifest } from '../package-manifest';
import { pathPattern } from './path-pattern';

const ROOT = realpathSync(findWorkspaceRoot(import.meta.dir));
const CONSUMER = join(import.meta.dir, '../probes/setup-race-game.ts');
const REGISTRIES: Readonly<Record<string, string>> = {
  'product/game-catalog/game-plugins-harness/src/harness-games.ts':
    'export const HARNESS_GAMES = [SETUP_RACE_GAME];',
  'product/game-catalog/game-plugins-shared/src/game-plugins.ts':
    'export const GAME_DEFINITIONS = [SETUP_RACE_GAME.shared];\nexport const PLAYABLE_GAME_DEFINITIONS = GAME_DEFINITIONS;',
  'product/game-catalog/game-plugins-client/src/game-plugins.client.ts':
    'export const GAME_CLIENT_DEFINITIONS = [SETUP_RACE_GAME.client];',
};

plugin({
  name: 'test-only-game-composition',
  setup(build) {
    for (const [path, source] of Object.entries(REGISTRIES))
      build.onLoad({ filter: new RegExp(`${pathPattern(path)}$`) }, () => ({
        contents: `import { SETUP_RACE_GAME } from ${JSON.stringify(CONSUMER)};\n${source}`,
        loader: 'js',
      }));
    for (const workspace of readWorkspaces(ROOT)) {
      const path = join(workspace.directory, 'package.json');
      const owner = readPackageManifest(path);
      if (owner.game === undefined) continue;
      const directory = workspace.path + '/';
      build.onLoad({ filter: new RegExp(pathPattern(`/${directory}`)) }, () => {
        throw new Error(`ISOLATION_BLOCKED_GAME: ${owner.name ?? path}`);
      });
    }
  },
});
