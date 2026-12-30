import { join } from 'node:path';
import { offeredCapabilities } from '@platform/turn-game-shared/game-capabilities';
import {
  CONFORMANCE_AREAS,
  type ConformanceArea,
} from '@product/game-plugins-harness/game-conformance';
import {
  offersAll,
  specificationGames,
} from '@product/game-plugins-harness/shared-specifications';
import type { TurnHarnessGame } from '@product/game-session-harness/harness-game';
import { planCodeSuites } from '../conformance/game-suite';
import { sharedSpecifications } from '../conformance-world';

export const TAKES_TURNS_LAW =
  'the first side moves first and every action passes the turn to the next declared side';

export function inheritedSpecifications(
  game: TurnHarnessGame
): readonly string[] {
  return sharedSpecifications().filter(
    (uri) => specificationGames(uri, [game]).length === 1
  );
}

export async function inheritedCodeSuites(
  game: TurnHarnessGame
): Promise<readonly string[]> {
  const planned = await planCodeSuites(join(import.meta.dir, '..'));
  return planned
    .filter((suite) => offersAll(game, [suite.area, ...(suite.needs ?? [])]))
    .map((suite) => suite.id);
}

export function areasOf(game: TurnHarnessGame): {
  readonly bound: readonly ConformanceArea[];
  readonly unsupported: readonly ConformanceArea[];
} {
  const offered = offeredCapabilities(game.shared.turnGame);
  const bound = CONFORMANCE_AREAS.filter(
    (area) => area === 'rules' || offered.includes(area)
  );
  return {
    bound,
    unsupported: CONFORMANCE_AREAS.filter((area) => !bound.includes(area)),
  };
}
