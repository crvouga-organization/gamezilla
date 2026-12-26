import {
  readWorkspaces,
  workspaceCategory,
} from '@platform/fs-server/workspaces';
import { committedParticipation } from './catalog-decisions';
import { REPOSITORY } from './catalog-files';

const WORKSPACES = readWorkspaces(REPOSITORY);
const EXCLUDED_RULES = committedParticipation().rules;
const MAIN_RULE_PACKAGES: Readonly<Record<string, readonly string[]>> = {
  chess: [
    'product/games/chess/chess-game-shared',
    'product/games/chess/chess-match-shared',
    'product/games/chess/chess-rules-shared',
  ],
  sokoban: ['product/games/sokoban/sokoban-shared'],
};

export function gameRulePackages(game: string): readonly string[] {
  const candidates = WORKSPACES.filter(
    (workspace) =>
      workspace.manifest['game'] === game &&
      workspace.manifest['language'] === 'typescript' &&
      workspaceCategory(workspace) === 'shared'
  ).map(({ path }) => path);
  const paths =
    MAIN_RULE_PACKAGES[game] ??
    candidates.filter((path) => !Object.hasOwn(EXCLUDED_RULES, path));
  if (paths.length === 0 || paths.some((path) => !candidates.includes(path)))
    throw new Error(`No matching shared rules workspace declares game ${game}`);
  return paths;
}
