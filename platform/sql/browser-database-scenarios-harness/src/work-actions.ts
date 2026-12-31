import {
  AWAKE,
  tabAt,
  tabsIn,
} from '@platform/browser-model-harness/browser-tabs';
import { pause, tabAction } from '@platform/browser-model-harness/tab-actions';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import type { Plan } from './app-page';
import { startClearing, startLook, startReset, startWork } from './app-page';
import type { AppPage, World } from './browser-world';
import { disturb, disturbing } from './calm';

const INNER_PAUSES_MS = [0, 1, 5, 60, 12_000];
const LONGEST_INNER_PAUSE_MS = 12_000;
const MOST_PATIENT_MS = 1_000;

const innerPause = fc.constantFrom(...INNER_PAUSES_MS);
const several = fc.integer({ min: 2, max: 3 });
const oftenAtOnce = fc.oneof(fc.constant(0), pause);

type Acting = CatalogAction<World>;
type Style = Pick<Plan, 'parts' | 'how' | 'pauseMs'>;

const onTab = tabAction<AppPage, World>;

export const ONE_SAVE: Plan = {
  kind: 'save',
  parts: 1,
  how: 'alone',
  pauseMs: 0,
  looksFirst: false,
};

const awakeGuests = (world: World): readonly number[] =>
  tabsIn(world, AWAKE).filter(
    (at) => tabAt(world, at).app?.page.app.client.isOwner() === false
  );

function guestsMostly(world: World): fc.Arbitrary<number> {
  const guests = awakeGuests(world);
  return fc.constantFrom(...tabsIn(world, AWAKE), ...guests, ...guests);
}

const moreBesideOthers =
  (weight: number) =>
  (world: World): number =>
    awakeGuests(world).length > 0 ? weight * 2 : weight;

function workAction(how: {
  readonly name: string;
  readonly weight: number;
  readonly kind: Plan['kind'];
  readonly looksFirst?: boolean;
  readonly styles: fc.Arbitrary<Style>;
}): Acting {
  return defineAction<World, [number, number, Style]>({
    name: how.name,
    weight: moreBesideOthers(how.weight),
    enabled: (world) => tabsIn(world, AWAKE).length > 0,
    sample: (world) =>
      gen(fc.tuple(guestsMostly(world), oftenAtOnce, how.styles)),
    act: async (world, at, thenMs, style) => {
      const { app } = tabAt(world, at);
      if (style.pauseMs > MOST_PATIENT_MS) disturb(world);
      if (app !== null)
        startWork(world, app, {
          ...style,
          kind: how.kind,
          looksFirst: how.looksFirst ?? false,
        });
      await world.session.advanceTime(thenMs);
    },
  });
}

export const onApp =
  (start: (world: World, app: AppPage) => void) =>
  (world: World, at: number): void => {
    const { app } = tabAt(world, at);
    if (app !== null) start(world, app);
  };

const styleOf = (...how: Style['how'][]): fc.Arbitrary<Style> =>
  fc.record({
    parts: several,
    how: fc.constantFrom(...how),
    pauseMs: innerPause,
  });

export const WORK_ACTIONS: readonly Acting[] = [
  onTab({ name: 'look', on: AWAKE, act: onApp(startLook) }),
  disturbing(
    onTab({ name: 'resetDatabase', on: AWAKE, act: onApp(startReset) })
  ),
  disturbing(
    onTab({ name: 'clearLocalData', on: AWAKE, act: onApp(startClearing) })
  ),
  defineAction<World, [number, number]>({
    name: 'save',
    weight: moreBesideOthers(5),
    enabled: (world) => tabsIn(world, AWAKE).length > 0,
    sample: (world) => gen(fc.tuple(guestsMostly(world), oftenAtOnce)),
    act: async (world, at, thenMs) => {
      onApp((_, app) => startWork(world, app, ONE_SAVE))(world, at);
      await world.session.advanceTime(thenMs);
    },
  }),
  workAction({
    name: 'saveTogether',
    weight: 4,
    kind: 'transaction',
    styles: styleOf('one by one', 'at once', 'batch', 'second try'),
  }),
  workAction({
    name: 'saveUrgently',
    weight: 3,
    kind: 'urgent',
    styles: fc.record({
      parts: several,
      how: fc.constantFrom('one by one', 'at once', 'batch'),
      pauseMs: fc.constantFrom(0, 1, 5),
    }),
  }),
  workAction({
    name: 'readThenSave',
    weight: 3,
    kind: 'transaction',
    looksFirst: true,
    styles: styleOf('one by one', 'at once'),
  }),
  workAction({
    name: 'giveUp',
    weight: 1,
    kind: 'given up',
    styles: styleOf('one by one', 'at once', 'batch'),
  }),
  workAction({
    name: 'breakOff',
    weight: 1,
    kind: 'broken',
    styles: styleOf('one by one', 'at once', 'batch', 'unheard'),
  }),
];

const TRANSACTIONS: ReadonlySet<string> = new Set([
  'saveTogether',
  'saveUrgently',
  'readThenSave',
  'giveUp',
  'breakOff',
]);

export const isWholeNumber = (
  value: unknown,
  most: number,
  least = 0
): boolean =>
  Number.isInteger(value) && Number(value) >= least && Number(value) <= most;

export function hasStyle(action: string, value: unknown): boolean {
  if (!TRANSACTIONS.has(action)) return true;
  return (
    typeof value === 'object' &&
    value !== null &&
    'parts' in value &&
    'pauseMs' in value &&
    isWholeNumber(value.parts, 3, 2) &&
    isWholeNumber(value.pauseMs, LONGEST_INNER_PAUSE_MS)
  );
}
