import * as z from 'zod';

export const SCENARIO_GROUP = z.object({
  name: z.string().min(1),
  home: z.string().min(1),
  targets: z.string().min(1),
  preloads: z.array(z.string()),
});

export type ScenarioGroup = Readonly<z.infer<typeof SCENARIO_GROUP>>;

const COMPONENTS = [
  'platform/testing/bun-test-solid-client/src/register.ts',
  'platform/testing/test-page-client/src/component-page.ts',
];
const WHOLE_APP = 'product/developer-tools/test-world-harness/src/preload.ts';

export const SCENARIO_GROUPS: readonly ScenarioGroup[] = [
  {
    name: 'services',
    home: 'platform/testing/service-scenarios-harness',
    targets: 'SERVICE_TARGETS',
    preloads: COMPONENTS,
  },
  {
    name: 'realtime',
    home: 'product/spaces/space-realtime-scenarios-harness',
    targets: 'REALTIME_TARGETS',
    preloads: COMPONENTS,
  },
  {
    name: 'spaces',
    home: 'product/spaces/space-scenarios-harness',
    targets: 'SPACE_TARGETS',
    preloads: [],
  },
  {
    name: 'accounts',
    home: 'platform/sign-in/sign-in-scenarios-harness',
    targets: 'ACCOUNT_TARGETS',
    preloads: [],
  },
  {
    name: 'subscription',
    home: 'product/billing/subscription-scenarios-harness',
    targets: 'SUBSCRIPTION_TARGETS',
    preloads: [],
  },
  {
    name: 'storage',
    home: 'platform/db/storage-scenarios-harness',
    targets: 'STORAGE_TARGETS',
    preloads: COMPONENTS,
  },
  {
    name: 'browser-database',
    home: 'platform/sql/browser-database-scenarios-harness',
    targets: 'BROWSER_DATABASE_TARGETS',
    preloads: [],
  },
  {
    name: 'phone-database',
    home: 'platform/device/phone-database-scenarios-harness',
    targets: 'PHONE_DATABASE_TARGETS',
    preloads: [],
  },
  {
    name: 'browser-device',
    home: 'product/app-shell/browser-device-scenarios-harness',
    targets: 'BROWSER_DEVICE_TARGETS',
    preloads: [],
  },
  {
    name: 'solo-spaces',
    home: 'product/spaces/solo-spaces-scenarios-harness',
    targets: 'SOLO_SPACES_TARGETS',
    preloads: [],
  },
  {
    name: 'infrastructure',
    home: 'platform/testing/storage-and-pubsub-scenarios-harness',
    targets: 'INFRASTRUCTURE_TARGETS',
    preloads: COMPONENTS,
  },
  {
    name: 'live-games',
    home: 'product/play/live-game-scenarios-harness',
    targets: 'LIVE_GAME_TARGETS',
    preloads: COMPONENTS,
  },
  {
    name: 'matches',
    home: 'product/game-catalog/match-scenarios-harness',
    targets: 'MATCH_TARGETS',
    preloads: [],
  },
  {
    name: 'commands',
    home: 'product/app-shell/command-scenarios-harness',
    targets: 'COMMAND_TARGETS',
    preloads: [],
  },
  {
    name: 'questions',
    home: 'product/app-shell/question-scenarios-harness',
    targets: 'QUESTION_TARGETS',
    preloads: [],
  },
  {
    name: 'apps',
    home: 'product/app-shell/app-scenarios-harness',
    targets: 'APP_TARGETS',
    preloads: [],
  },
  {
    name: 'games',
    home: 'product/game-catalog/game-scenarios-harness',
    targets: 'GAME_TARGETS',
    preloads: COMPONENTS,
  },
  {
    name: 'turn-games',
    home: 'product/game-catalog/turn-game-scenarios-harness',
    targets: 'TURN_GAME_TARGETS',
    preloads: COMPONENTS,
  },
  {
    name: 'arcade',
    home: 'product/game-catalog/arcade-scenarios-harness',
    targets: 'ARCADE_TARGETS',
    preloads: COMPONENTS,
  },
  {
    name: 'puzzles',
    home: 'product/game-catalog/puzzle-scenarios-harness',
    targets: 'PUZZLE_TARGETS',
    preloads: COMPONENTS,
  },
  {
    name: 'journeys',
    home: 'product/journeys/journey-scenarios-harness',
    targets: 'JOURNEY_TARGETS',
    preloads: [...COMPONENTS, WHOLE_APP],
  },
  {
    name: 'anywhere',
    home: 'product/journeys/wander-scenarios-harness',
    targets: 'WANDER_TARGETS',
    preloads: [...COMPONENTS, WHOLE_APP],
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
