import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';

export type ScenarioGroup = {
  readonly name: string;
  readonly home: string;
  readonly preloads: readonly string[];
  readonly load: () => Promise<readonly ScenarioTarget[]>;
};

const COMPONENTS = 'pkgs/bun-test-solid-client-ts/src/preload.ts';
const WHOLE_APP = 'libs/harness-ts/src/preload.ts';

export const SCENARIO_GROUPS: readonly ScenarioGroup[] = [
  {
    name: 'services',
    home: 'libs/service-scenarios-harness-ts',
    preloads: [COMPONENTS],
    load: async () => {
      const { SERVICE_TARGETS } = await import(
        '@libs/service-scenarios-harness-ts/targets'
      );
      return SERVICE_TARGETS;
    },
  },
  {
    name: 'realtime',
    home: 'libs/realtime-scenarios-harness-ts',
    preloads: [COMPONENTS],
    load: async () => {
      const { REALTIME_TARGETS } = await import(
        '@libs/realtime-scenarios-harness-ts/targets'
      );
      return REALTIME_TARGETS;
    },
  },
  {
    name: 'live-games',
    home: 'libs/live-game-scenarios-harness-ts',
    preloads: [COMPONENTS],
    load: async () => {
      const { LIVE_GAME_TARGETS } = await import(
        '@libs/live-game-scenarios-harness-ts/targets'
      );
      return LIVE_GAME_TARGETS;
    },
  },
  {
    name: 'games',
    home: 'libs/game-scenarios-harness-ts',
    preloads: [COMPONENTS],
    load: async () => {
      const { GAME_TARGETS } = await import(
        '@libs/game-scenarios-harness-ts/targets'
      );
      return GAME_TARGETS;
    },
  },
  {
    name: 'turn-games',
    home: 'libs/turn-game-scenarios-harness-ts',
    preloads: [COMPONENTS],
    load: async () => {
      const { MATCHED_TARGETS, RULES_TARGETS } = await import(
        '@libs/turn-game-scenarios-harness-ts/targets'
      );
      return [...RULES_TARGETS, ...MATCHED_TARGETS];
    },
  },
  {
    name: 'arcade',
    home: 'libs/arcade-scenarios-harness-ts',
    preloads: [COMPONENTS],
    load: async () => {
      const { ARCADE_TARGETS } = await import(
        '@libs/arcade-scenarios-harness-ts/targets'
      );
      return ARCADE_TARGETS;
    },
  },
  {
    name: 'puzzles',
    home: 'libs/puzzle-scenarios-harness-ts',
    preloads: [COMPONENTS],
    load: async () => {
      const { PUZZLE_TARGETS } = await import(
        '@libs/puzzle-scenarios-harness-ts/targets'
      );
      return PUZZLE_TARGETS;
    },
  },
  {
    name: 'journeys',
    home: 'libs/journey-scenarios-harness-ts',
    preloads: [COMPONENTS, WHOLE_APP],
    load: async () => {
      const { JOURNEY_TARGETS } = await import(
        '@libs/journey-scenarios-harness-ts/targets'
      );
      return JOURNEY_TARGETS;
    },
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
