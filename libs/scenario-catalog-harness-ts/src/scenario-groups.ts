import * as z from 'zod';

export const SCENARIO_GROUP = z.object({
  name: z.string().min(1),
  home: z.string().min(1),
  targets: z.string().min(1),
  preloads: z.array(z.string()),
});

export type ScenarioGroup = Readonly<z.infer<typeof SCENARIO_GROUP>>;

const COMPONENTS = 'pkgs/bun-test-solid-client-ts/src/preload.ts';
const WHOLE_APP = 'libs/harness-ts/src/preload.ts';

export const SCENARIO_GROUPS: readonly ScenarioGroup[] = [
  {
    name: 'room',
    home: 'pkgs/room-root-harness-ts',
    targets: 'ROOM_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'matchmaking',
    home: 'pkgs/matchmaking-root-harness-ts',
    targets: 'MATCHMAKING_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'sync-engine',
    home: 'pkgs/sync-engine-harness-ts',
    targets: 'SYNC_ENGINE_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'realtime',
    home: 'libs/realtime-scenarios-harness-ts',
    targets: 'REALTIME_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'spaces',
    home: 'libs/space-scenarios-harness-ts',
    targets: 'SPACE_TARGETS',
    preloads: [],
  },
  {
    name: 'auth',
    home: 'pkgs/auth-root-harness-ts',
    targets: 'AUTH_TARGETS',
    preloads: [],
  },
  {
    name: 'membership',
    home: 'libs/membership-scenarios-harness-ts',
    targets: 'MEMBERSHIP_TARGETS',
    preloads: [],
  },
  {
    name: 'storage',
    home: 'libs/storage-scenarios-harness-ts',
    targets: 'STORAGE_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'browser-database',
    home: 'libs/browser-database-scenarios-harness-ts',
    targets: 'BROWSER_DATABASE_TARGETS',
    preloads: [],
  },
  {
    name: 'browser-device',
    home: 'libs/browser-device-scenarios-harness-ts',
    targets: 'BROWSER_DEVICE_TARGETS',
    preloads: [],
  },
  {
    name: 'infrastructure',
    home: 'libs/infrastructure-scenarios-harness-ts',
    targets: 'INFRASTRUCTURE_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'live-games',
    home: 'libs/live-game-scenarios-harness-ts',
    targets: 'LIVE_GAME_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'matches',
    home: 'libs/match-scenarios-harness-ts',
    targets: 'MATCH_TARGETS',
    preloads: [],
  },
  {
    name: 'commands',
    home: 'libs/command-scenarios-harness-ts',
    targets: 'COMMAND_TARGETS',
    preloads: [],
  },
  {
    name: 'games',
    home: 'libs/game-scenarios-harness-ts',
    targets: 'GAME_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'turn-games',
    home: 'libs/turn-game-scenarios-harness-ts',
    targets: 'TURN_GAME_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'arcade',
    home: 'libs/arcade-scenarios-harness-ts',
    targets: 'ARCADE_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'puzzles',
    home: 'libs/puzzle-scenarios-harness-ts',
    targets: 'PUZZLE_TARGETS',
    preloads: [COMPONENTS],
  },
  {
    name: 'journeys',
    home: 'libs/journey-scenarios-harness-ts',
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
