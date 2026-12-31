import { assert } from '@platform/assert-shared/singleton';
import { formFactorForWidth } from '@product/ui-quality-shared/presets';
import {
  partitionBalanced,
  type ScreenScenarioSpec,
  type StoryCatalogEntry,
  screenCaptionOf,
} from './scoring';
import { collectScenarios } from './story-catalog';

export type Policy = 'smoke' | 'sweep' | 'full';

const viewports = [
  [320, 568],
  [359, 640],
  [360, 640],
  [390, 480],
  [430, 932],
  [599, 360],
  [600, 360],
  [639, 700],
  [640, 700],
  [767, 1024],
  [768, 1024],
  [844, 390],
  [915, 560],
  [915, 561],
  [1023, 768],
  [1024, 768],
  [1279, 800],
  [1280, 800],
  [1366, 768],
  [1920, 1080],
  [2560, 1080],
] as const;

const themes = ['dark', 'light'] as const;

export function environments(desktop: boolean) {
  return viewports.flatMap(([width, height]) => {
    if (desktop && width < 1024) return [];
    return themes.flatMap((theme) => {
      const base = { width, height, theme };
      return width <= 430 || (width <= 915 && height <= 560)
        ? [
            { ...base, safeArea: 'none' },
            { ...base, safeArea: 'iphone' },
          ]
        : [{ ...base, safeArea: 'none' }];
    });
  });
}

function boundary(
  base: ScreenScenarioSpec,
  environment: ReturnType<typeof environments>[number]
): ScreenScenarioSpec {
  const { width, height, theme, safeArea } = environment;
  const suffix = '@' + [width + 'x' + height, theme, safeArea].join('-');
  const globals = { ...base.globals, theme, safeArea };
  return {
    ...base,
    width,
    height,
    globals,
    key: base.key + suffix,
    suffix: base.suffix + suffix,
    formFactor: formFactorForWidth(width),
    caption: screenCaptionOf({ ...base, width, globals }),
  };
}

function choose<T>(list: readonly T[], position: number): T {
  if (list.length === 0) throw Error('No valid experience for fixture');
  assert.positiveInteger(
    list.length,
    'experience choice list must be non-empty'
  );
  const choice = list[position % list.length];
  if (choice === undefined) throw Error('No valid experience for fixture');
  return choice;
}

function representatives<T>(
  items: readonly T[],
  group: (item: T) => string,
  seed: number
) {
  const byGroup = new Map<string, T[]>();
  for (const item of items) {
    const id = group(item);
    const bucket = byGroup.get(id) ?? [];
    bucket.push(item);
    byGroup.set(id, bucket);
  }
  return Array.from(byGroup.values(), (items) => choose(items, seed));
}

export const regressions = [
  'screens-games-quoridor-four--opening@320x568-light-none',
  'screens-games-word-tiles-board--opening@600x360-dark-iphone',
  'screens-game-sessions-stage-board-priority--four-players-desktop@600x360-dark-iphone',
  'screens-games-connect-four-variants--pop-out-win@599x360-light-iphone',
  'screens-game-home-how-to-play--skill-check-hint@390x480-light-none',
  'product-bug-report-surface--element-picker-active@915x560-dark-iphone',
  'product-bug-report-surface--markup-studio-active@430x932-light-iphone',
  'screens-games-hearts-variants--guaranteed-claim@390x480-light-iphone',
  'screens-games-hearts-board--passing@599x360-dark-none',
  'screens-games-battleship-board--correct-target-before-firing@600x360-light-iphone',
  'screens-games-battleship-board--corrected-aim@600x360-light-iphone',
  'screens-account-email-sign-in--resend-failed@844x390-dark-iphone',
  'screens-space-join--join-not-confirmed@844x390-dark-iphone',
  'screens-shell-app-bar--reconnecting-with-long-labels-1440@1279x800-light-none',
  'screens-games-hearts-board--pass-through-first-trick@915x560-light-none',
  'screens-games-hearts-board--queen-taken@915x561-light-none',
  'screens-games-word-tiles-board--assign-a-blank@844x390-dark-iphone',
  'screens-games-quoridor-hill--four-player-round@844x390-light-iphone',
  'screens-search-people--failed@844x390-dark-none',
  'screens-games-sokoban-relay--two-clients@767x1024-dark-none',
  'screens-games-light-cycles-stage--resumed-steering@600x360-light-iphone',
  'screens-game-sessions-result--rematch-refused@599x360-light-none',
  'screens-games-quoridor-classic--rotate-wall-preview@599x360-dark-iphone',
  'screens-games-quoridor-classic--rotate-wall-preview@390x480-light-none',
  'screens-shell-local-database-boot-error--long-message@599x360-light-iphone',
  'product-bug-report--dragging-files-over@390x480-light-iphone',
  'screens-games-word-tiles-puzzle--enlarged-blank@390x480-light-iphone',
  'screens-games-word-tiles-puzzle--ready@600x360-dark-none',
  'screens-inspector-client-sql--query-results@390x480-light-none',
  'screens-matchmaking-stage--command-refused@390x480-light-none',
  'screens-puzzle-feed-stage--spectating@390x480-light-none',
  'screens-games-battleship-setup--on-the-setup-screen@360x640-dark-none',
  'screens-billing--payment-failed@320x568-dark-iphone',
  'screens-games-word-tiles-board--your-turn@320x568-dark-none',
  'screens-space-join--join-not-confirmed@320x568-dark-none',
  'space-in-game--screen-battleship-guest@320x568-light-iphone',
  'screens-space-join--join-not-confirmed@599x360-dark-iphone',
  'screens-game-sessions-home--connection-needed@599x360-light-none',
];

function profileOffset(key: string) {
  let value = 0;
  for (const ch of key) value = (value * 31 + ch.charCodeAt(0)) >>> 0;
  return value;
}

function rotation(
  primary: ScreenScenarioSpec[],
  desktop: Set<string>,
  seed: number
) {
  const samples: ScreenScenarioSpec[] = [];
  const fixed: ScreenScenarioSpec[] = [];
  const profiles = [environments(false), environments(true)] as const;
  let combinations = 0;
  const required = new Set(regressions.map((key) => key.split('@')[0]));
  for (const state of primary) {
    const options = profiles[desktop.has(state.storyId) ? 1 : 0];
    combinations += options.length;
    samples.push(
      boundary(state, choose(options, seed + profileOffset(state.key)))
    );
    if (!required.has(state.key)) continue;
    for (const option of options) {
      const pin = boundary(state, option);
      if (regressions.includes(pin.key)) fixed.push(pin);
    }
  }
  return { samples, fixed, combinations };
}

export function planExperience(
  stories: readonly StoryCatalogEntry[],
  policy: Policy,
  seed: number,
  shard: string
) {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw Error('Expected a 32-bit unsigned seed');
  const canonical = collectScenarios({ stories, scope: 'all' });
  const owners = new Map(
    stories.map((s) => [s.id, s.importPath.split('/src/')[0] ?? s.importPath])
  );
  const desktop = new Set(
    stories.filter((s) => s.tags.includes('viewport-desktop')).map((s) => s.id)
  );
  const primary = representatives(
    canonical,
    (s) => JSON.stringify([s.storyId, s.globals]),
    0
  );
  const { samples, fixed, combinations } = rotation(primary, desktop, seed);
  const rotating = new Set(samples.map((s) => s.key));
  const all = [
    ...canonical,
    ...samples,
    ...fixed.filter((s) => !rotating.has(s.key)),
  ];
  if (!all.length || new Set(all.map((s) => s.key)).size !== all.length)
    throw Error('Empty or duplicate experience inventory');
  const critical = canonical.filter((s) => s.globals['spaceViewpoint']);
  const owner = (s: ScreenScenarioSpec) => owners.get(s.storyId) ?? s.title;
  const smoke = [
    ...fixed,
    ...representatives(primary, owner, seed),
    ...representatives(samples, owner, seed),
    ...representatives(
      critical,
      (s) => [s.storyId, s.globals['spaceViewpoint']].join('/'),
      seed
    ),
  ];
  const pool = policy === 'sweep' ? [...samples, ...critical, ...smoke] : smoke;
  const required = new Set((policy === 'full' ? all : pool).map((s) => s.key));
  const selected = partitionBalanced(
    all.filter((s) => required.has(s.key)),
    shard
  );
  if (!selected.length) throw Error('No scenarios assigned to shard ' + shard);
  return {
    all,
    selected,
    combinations: combinations + canonical.length,
    smoke: new Set(smoke.map((s) => s.key)),
  };
}

export function enumerateStory(story: StoryCatalogEntry) {
  const canonical = collectScenarios({ stories: [story], scope: 'all' });
  const primary = representatives(
    canonical,
    (s) => JSON.stringify(s.globals),
    0
  );
  const profiles = environments(story.tags.includes('viewport-desktop'));
  return [
    ...canonical,
    ...primary.flatMap((s) => profiles.map((profile) => boundary(s, profile))),
  ];
}

export function unverified(state: ScreenScenarioSpec) {
  const { key, storyId, title, storyName, width, height, globals } = state;
  return {
    key,
    storyId,
    title,
    storyName,
    width,
    height,
    globals,
    status: 'unverified' as const,
    reason: 'Outside this selection',
    findings: [],
    metrics: {},
  };
}
