import {
  readWorkspaces,
  workspaceCategory,
} from '@pkgs/fs-server-ts/workspaces';
import { REPOSITORY } from './catalog-files';

const WORKSPACES = readWorkspaces(REPOSITORY);
const MAIN_RULE_PACKAGES: Readonly<Record<string, readonly string[]>> = {
  chess: [
    'libs/chess-game-shared-ts',
    'libs/chess-rules-shared-ts',
    'pkgs/chess-rules-shared-ts',
  ],
  sokoban: ['libs/sokoban-shared-ts'],
};

export function gameRulePackages(game: string): readonly string[] {
  const candidates = WORKSPACES.filter(
    (workspace) =>
      workspace.manifest['game'] === game &&
      workspace.manifest['language'] === 'typescript' &&
      workspaceCategory(workspace) === 'shared'
  ).map(({ path }) => path);
  const paths = MAIN_RULE_PACKAGES[game] ?? candidates;
  if (paths.length === 0 || paths.some((path) => !candidates.includes(path)))
    throw new Error(`No matching shared rules workspace declares game ${game}`);
  return paths;
}
