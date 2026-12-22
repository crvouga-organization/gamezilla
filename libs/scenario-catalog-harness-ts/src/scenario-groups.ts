import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';

export type ScenarioGroup = {
  readonly name: string;
  readonly home: string;
  readonly preloads: readonly string[];
  readonly load: () => Promise<readonly ScenarioTarget[]>;
};

const COMPONENTS = 'pkgs/bun-test-solid-client-ts/src/preload.ts';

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
];

export function scenarioGroup(name: string): ScenarioGroup {
  const group = SCENARIO_GROUPS.find((known) => known.name === name);
  if (group === undefined)
    throw new Error(
      `no scenario group is named ${name}; there are ${SCENARIO_GROUPS.map((known) => known.name).join(', ')}`
    );
  return group;
}
