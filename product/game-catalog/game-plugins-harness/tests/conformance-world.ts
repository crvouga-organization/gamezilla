import { join, relative } from 'node:path';
import { recordVariantRequirements } from '@platform/conformance-server/evidence-store';
import { slashPath } from '@platform/os-shared/slash-path';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import {
  requiredGames,
  SHARED_SPECIFICATION_KINDS,
  specificationGames,
} from '@product/game-plugins-harness/shared-specifications';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import type {
  HarnessGame,
  TurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import { isTurnHarnessGame } from '@product/game-session-harness/harness-game';
import {
  isLiveBrowserMode,
  type OpenHarnessOptions,
  resolveHarnessMode,
} from '@product/test-world-harness/mode';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { packageSpecs } from '@product/test-world-harness/spec-sources';
import { SOLO_COUNT_GAME } from './probes/solo-count-game';
import { COUNTING_RACE_GAME } from './reference-game/counting-race-game';
import { SECRET_PICK_GAME } from './reference-game/secret-pick-game';

export const CONFORMANCE_GAMES: readonly HarnessGame[] = isLiveBrowserMode(
  resolveHarnessMode()
)
  ? HARNESS_GAMES
  : [...HARNESS_GAMES, COUNTING_RACE_GAME, SOLO_COUNT_GAME, SECRET_PICK_GAME];

export function gamesHeldTo(specUri: string): readonly HarnessGame[] {
  return specificationGames(specUri, CONFORMANCE_GAMES);
}

export function turnGamesHeldTo(specUri: string): readonly TurnHarnessGame[] {
  return gamesHeldTo(specUri).map((game) => {
    if (!isTurnHarnessGame(game))
      throw new Error(`${specUri}: ${game.label} has no turn capability`);
    return game;
  });
}

const ROOT = join(import.meta.dir, '../../../..');

export function sharedSpecifications(): readonly string[] {
  return packageSpecs(join(import.meta.dir, '..'), ROOT)
    .map((path) => slashPath(relative(ROOT, path)))
    .filter((uri) =>
      SHARED_SPECIFICATION_KINDS.some((kind) => uri.endsWith(kind))
    );
}

export function declareRequiredGames(): void {
  const reportDir = process.env['HARNESS_REPORT_DIR'];
  if (reportDir === undefined || reportDir === '') return;
  recordVariantRequirements(reportDir, {
    packageName: '@product/game-plugins-harness',
    ...requiredGames(sharedSpecifications(), CONFORMANCE_GAMES),
  });
}

export function conformanceVariants(
  specUri: string
): readonly { readonly id: string; readonly label: string }[] {
  return gamesHeldTo(specUri).map((game) => ({
    id: game.shared.id,
    label: game.label,
  }));
}

export function conformanceGameOf(
  variant: { readonly id: string } | undefined,
  run: string
): HarnessGame {
  const game = CONFORMANCE_GAMES.find(
    (candidate) => candidate.shared.id === variant?.id
  );
  if (game === undefined) throw new Error(`${run}: no game for this run`);
  return game;
}

export function turnConformanceGameOf(
  variant: { readonly id: string } | undefined,
  run: string
): TurnHarnessGame {
  const game = conformanceGameOf(variant, run);
  if (!isTurnHarnessGame(game))
    throw new Error(`${run}: ${game.label} has no turn capability`);
  return game;
}

export const CONFORMANCE_SYSTEM = gameSystem('games', CONFORMANCE_GAMES, {
  knownPuzzles: true,
});

export function openConformanceHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openGameHarness(CONFORMANCE_SYSTEM, options);
}
