import { present } from '@platform/assert-shared/present';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import type { SimulationHarnessGame } from '@product/game-session-harness/harness-game';
import { isSimulationHarnessGame } from '@product/game-session-harness/harness-game';
import { LIGHT_CYCLES_LIFECYCLE_TARGET } from '@product/light-cycles-harness/light-cycles-lifecycle-system';
import { LIGHT_CYCLES_NETWORK_TARGET } from '@product/light-cycles-harness/light-cycles-network-system';
import { PONG_NETWORK_TARGET } from '@product/pong-harness/pong-network-system';
import type { ArcadeLaw } from './arcade-invariants';
import { arcadeTarget } from './arcade-target';
import { inputQueueTarget } from './input-queue-target';
import { LIGHT_CYCLES_LAWS, roundsStarted } from './light-cycles-rules';
import { onlineTarget } from './online-target';
import { playGoesOn } from './play-goes-on';
import { returnsAndPoints } from './pong-court';
import { PONG_LAWS } from './pong-rules';

export const REAL_TIME_GAMES: readonly SimulationHarnessGame[] =
  HARNESS_GAMES.filter((game) => isSimulationHarnessGame(game));

const LAWS: Readonly<Record<string, readonly ArcadeLaw[]>> = {
  pong: [...PONG_LAWS, playGoesOn({ count: returnsAndPoints, withinS: 30 })],
  'light-cycles': [
    ...LIGHT_CYCLES_LAWS,
    playGoesOn({ count: roundsStarted, withinS: 150 }),
  ],
};

export function lawsOf({
  shared,
}: SimulationHarnessGame): readonly ArcadeLaw[] {
  const family = shared.registration.rules.family ?? shared.id;
  return present(LAWS[family], `the rules play in ${family} has to keep to`);
}

export const MATCH_TARGETS = REAL_TIME_GAMES.map((game) =>
  arcadeTarget(game, { laws: lawsOf(game) })
);

export const ONLINE_TARGETS = REAL_TIME_GAMES.map((game) => onlineTarget(game));

export const INPUT_QUEUE_TARGET = inputQueueTarget();

export const ROOM_TARGETS: readonly ScenarioTarget[] = [
  PONG_NETWORK_TARGET,
  LIGHT_CYCLES_NETWORK_TARGET,
  LIGHT_CYCLES_LIFECYCLE_TARGET,
];

export const ARCADE_TARGETS: readonly ScenarioTarget[] = [
  ...MATCH_TARGETS,
  ...ONLINE_TARGETS,
  INPUT_QUEUE_TARGET,
  ...ROOM_TARGETS,
];
