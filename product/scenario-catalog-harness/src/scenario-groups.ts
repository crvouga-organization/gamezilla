import * as z from 'zod';

export const SCENARIO_GROUP = z.object({
  name: z.string().min(1),
  home: z.string().min(1),
  targets: z.string().min(1),
  preloads: z.array(z.string()),
});

export type ScenarioGroup = Readonly<z.infer<typeof SCENARIO_GROUP>>;

const COMPONENTS = 'platform/bun-test-solid-client/src/preload.ts';
const WHOLE_APP = 'product/app-harness/src/preload.ts';

export const SCENARIO_GROUPS: readonly ScenarioGroup[] = [
  {
    name: 'room',
    home: 'platform/room-harness',
    targets: 'ROOM_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'matchmaking',
    home: 'platform/matchmaking-harness',
    targets: 'MATCHMAKING_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'sync-engine',
    home: 'platform/sync-engine-harness',
    targets: 'SYNC_ENGINE_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'realtime',
    home: 'product/realtime-scenarios-harness',
    targets: 'REALTIME_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'spaces',
    home: 'product/space-scenarios-harness',
    targets: 'SPACE_TARGETS',
    preloads: [],
  },
  {
    name: 'auth',
    home: 'platform/auth-harness',
    targets: 'AUTH_TARGETS',
    preloads: [],
  },
  {
    name: 'membership',
    home: 'product/membership-scenarios-harness',
    targets: 'MEMBERSHIP_TARGETS',
    preloads: [],
  },
  {
    name: 'storage',
    home: 'product/storage-scenarios-harness',
    targets: 'STORAGE_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'browser-database',
    home: 'product/browser-database-scenarios-harness',
    targets: 'BROWSER_DATABASE_TARGETS',
    preloads: [],
  },
  {
    name: 'browser-device',
    home: 'product/browser-device-scenarios-harness',
    targets: 'BROWSER_DEVICE_TARGETS',
    preloads: [],
  },
  {
    name: 'infrastructure',
    home: 'product/infrastructure-scenarios-harness',
    targets: 'INFRASTRUCTURE_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'live-games',
    home: 'product/live-game-scenarios-harness',
    targets: 'LIVE_GAME_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'matches',
    home: 'product/match-scenarios-harness',
    targets: 'MATCH_TARGETS',
    preloads: [],
  },
  {
    name: 'commands',
    home: 'product/command-scenarios-harness',
    targets: 'COMMAND_TARGETS',
    preloads: [],
  },
  {
    name: 'games',
    home: 'product/game-scenarios-harness',
    targets: 'GAME_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'turn-games',
    home: 'product/turn-game-scenarios-harness',
    targets: 'TURN_GAME_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'arcade',
    home: 'product/arcade-scenarios-harness',
    targets: 'ARCADE_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'puzzles',
    home: 'product/puzzle-scenarios-harness',
    targets: 'PUZZLE_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'journeys',
    home: 'product/journey-scenarios-harness',
    targets: 'JOURNEY_TARGETS',
    preloads: [COMPONENTS, WHOLE_APP],
  },
];

export function scenarioGroup(name: string): ScenarioGroup {
  const group = SCENARIO_GROUPS.find((known) => known.name === name);
  if (group === undefined)
    throw new Error(
      `no scenario group is named ${name}; there are ${SCENARIO_GROUPS.map((known) => known.name).join(', ')}`
    );
  return group;
}
