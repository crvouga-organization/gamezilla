import {
  AWAKE,
  tabAt,
  tabsIn,
} from '@platform/browser-model-harness/browser-tabs';
import {
  browserAction,
  LONGEST_PAUSE_MS,
  pause,
  tabAction,
  tabTroubles,
  visitingActions,
} from '@platform/browser-model-harness/tab-actions';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import {
  combineFaults,
  directFaults,
} from '@platform/deterministic-scenario-shared/system-definition';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import {
  AREA_FAULTS,
  areaFaults,
  areaTroubles,
  GENTLY,
  isTroubleStep,
  isWholeNumber,
  watchAreaEffects,
} from '@product/browser-device-scenarios-harness/area-troubles';
import fc from 'fast-check';
import { renameSpace, shareSpace, startSpace, stopSpace } from './work';
import type { SoloApp, SoloSpace, SoloWorld } from './world';
import { forgetKeptSpaces, forgetUnsavedSpaces } from './world';

const WAYS_MS = [1, 1, 5, 60, 700];
const LONGEST_WAY_MS = 700;
const MOST_SPACES = 5;
const SPACE_ACTIONS: ReadonlySet<string> = new Set([
  'renameSpace',
  'shareSpace',
  'stopSpace',
]);

function spacesFor(
  { spaces, server }: SoloWorld,
  { spaces: page }: SoloApp
): readonly SoloSpace[] {
  return spaces.filter(({ id }) => page.shown().has(id) || server.has(id));
}

function choices(world: SoloWorld): readonly (readonly [number, number])[] {
  return tabsIn(world, AWAKE).flatMap((at) => {
    const { app } = tabAt(world, at);
    if (app === null) return [];
    return spacesFor(world, app).map(
      (space) => [at, world.spaces.indexOf(space)] as const
    );
  });
}

function spaceAction(
  name: string,
  weight: number,
  act: (
    world: SoloWorld,
    app: SoloApp,
    space: SoloSpace,
    wayMs: number
  ) => unknown
): CatalogAction<SoloWorld> {
  return defineAction<SoloWorld, [number, number, number, number]>({
    name,
    weight,
    enabled: (world) => choices(world).length > 0,
    sample: (world) =>
      gen(
        fc
          .tuple(
            fc.constantFrom(...choices(world)),
            pause,
            fc.constantFrom(...WAYS_MS)
          )
          .map(([[at, which], thenMs, wayMs]) => [at, thenMs, which, wayMs])
      ),
    act: async (world, at, thenMs, ...[which, wayMs]) => {
      const { app } = tabAt(world, at);
      const space = world.spaces[which];
      if (app !== null && space && spacesFor(world, app).includes(space))
        act(world, app, space, wayMs);
      await world.session.advanceTime(thenMs);
    },
  });
}

export const SOLO_ACTIONS: readonly CatalogAction<SoloWorld>[] = [
  ...visitingActions<SoloApp, SoloWorld>(),
  tabAction<SoloApp, SoloWorld>({
    name: 'startSpace',
    on: AWAKE,
    weight: ({ spaces }) => (spaces.length < MOST_SPACES ? 3 : 0),
    act: (world, at) => {
      const { app } = tabAt(world, at);
      if (app !== null) startSpace(world, app);
    },
  }),
  spaceAction('renameSpace', 5, renameSpace),
  spaceAction('shareSpace', 6, shareSpace),
  spaceAction('stopSpace', 4, stopSpace),
  browserAction<SoloWorld>({
    name: 'serverRefuses',
    enabled: ({ network }) => network.refusedAfterMs === null,
    act: ({ network }, thenMs) => {
      network.refusedAfterMs = thenMs;
    },
  }),
  browserAction<SoloWorld>({
    name: 'serverAccepts',
    enabled: ({ network }) => network.refusedAfterMs !== null,
    act: ({ network }) => {
      network.refusedAfterMs = null;
    },
  }),
  ...tabTroubles<SoloApp, SoloWorld>(GENTLY),
  ...areaTroubles<SoloApp, SoloWorld>({
    unsaved: forgetUnsavedSpaces,
    everything: forgetKeptSpaces,
  }),
];

export const watchSoloFaults = combineFaults<SoloWorld>(
  watchAreaEffects('serverRefuses'),
  directFaults<SoloWorld>(areaFaults)
);

export const SOLO_FAULTS: Readonly<Record<string, FaultSpec>> = {
  ...AREA_FAULTS,
  serverRefuses: {
    fault: 'failed-request',
    boundary: 'server that starts a shared space',
    level: 'ordinary',
    contract:
      'The server may refuse a space it does not have yet, for example above the hosting limit. It accepts one it has, and starts it only once.',
  },
};

export function isSoloStep(step: ScenarioStep): boolean {
  const { action, args } = step;
  if (action === 'serverRefuses' || action === 'serverAccepts')
    return isWholeNumber(args[0], LONGEST_PAUSE_MS);
  return (
    isTroubleStep(step) &&
    (!SPACE_ACTIONS.has(action) ||
      (isWholeNumber(args[2], 100) && isWholeNumber(args[3], LONGEST_WAY_MS)))
  );
}
