import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  actorBootReference,
  actorBundleViolations,
  BUNDLE_BUDGETS,
  budgetsWithoutReleaseConfiguration,
  bundleBudgetViolations,
  dynamicChunkPreloads,
  openingDocumentPaths,
  startupCodeBudgetBytes,
  staticChunkImports,
} from './bundle-budget';
import {
  builtChunkNames,
  missingChunks,
  withBuiltNames,
} from './bundle-closure';
import { chunkImportCycles } from './chunk-import-cycles';
import { gameRuleViolations } from './game-rule-chunks';

const HTML = `<script type="module" src="/assets/index-a.js"></script>
<link rel="modulepreload" href="/assets/vendor-b.js">
<link rel="stylesheet" href="/assets/index-c.css">
<link rel="icon" href="/favicon.ico">`;

const WITHIN = [
  { path: 'assets/index-a.js', bytes: 250_000 },
  { path: 'assets/vendor-b.js', bytes: 100_000 },
  { path: 'assets/index-c.css', bytes: 110_000 },
  {
    path: 'assets/main-d.js',
    bytes: 1_100_000,
    imports: ['assets/vendor-b.js', 'assets/shared-g.js'],
  },
  { path: 'assets/shared-g.js', bytes: 400_000, imports: [] },
  { path: 'assets/lazy-e.js', bytes: 500_000 },
];

test('the opening set is exactly the scripts, stylesheets and fonts the first document names', () => {
  expect(openingDocumentPaths(HTML)).toEqual([
    'assets/index-a.js',
    'assets/vendor-b.js',
    'assets/index-c.css',
  ]);
});

test('a stylesheet the landing loads behind its printed rules still counts as opening', () => {
  const html = `<meta name="opening-styles" content="/assets/index-c.css /assets/app-f.css"><script type="module" src="/assets/index-a.js"></script>`;
  expect(openingDocumentPaths(html)).toEqual([
    'assets/index-a.js',
    'assets/index-c.css',
    'assets/app-f.css',
  ]);
});

test('a bundle inside every budget passes', () => {
  expect(bundleBudgetViolations(WITHIN, HTML)).toEqual([]);
});

test('the navigation budget catches growth across many chunks without charging startup twice', () => {
  const html = `${HTML}
    <meta name="staged:navigation" content="/assets/a.js,/assets/base.css /assets/b.js /assets/a.js">
    <meta name="staged:later" content="/assets/lazy-e.js">`;
  const files = [
    ...WITHIN,
    {
      path: 'assets/a.js',
      bytes: 300_000,
      imports: ['assets/c.js', 'assets/vendor-b.js'],
    },
    { path: 'assets/b.js', bytes: 300_000, imports: ['assets/c.js'] },
    { path: 'assets/c.js', bytes: 300_000 },
  ];
  const violations = (bytes: number) =>
    bundleBudgetViolations(
      [...files, { path: 'assets/base.css', bytes }],
      html
    );
  expect(violations(10_000)).toEqual([]);
  const [violation] = violations(10_001);
  expect(violation).toContain('navigation code');
  expect(violation).toContain('exceeds the 910000 byte budget by 1');
});

test('search cannot pull the room or its games into the first tab switch', () => {
  const html = `${HTML}
    <meta name="staged:navigation" content="/assets/search-c.js /assets/space-a.js">`;
  const files = [
    ...WITHIN,
    { path: 'assets/search-results-list-d.js', bytes: 100_000 },
    {
      path: 'assets/space-a.js',
      bytes: 350_000,
      imports: ['assets/turn-games-b.js'],
    },
    { path: 'assets/turn-games-b.js', bytes: 350_000 },
  ];
  const violations = (imports: string[]) =>
    bundleBudgetViolations(
      [...files, { path: 'assets/search-c.js', bytes: 130_000, imports }],
      html
    );
  expect(violations(['assets/vendor-b.js', 'assets/shared-g.js'])).toEqual([]);
  expect(violations(['assets/space-a.js'])[0]).toContain(
    'search tab and its static imports beyond startup: 830000 bytes'
  );
});

// regression: opening-a-list-evaluates-every-game
test('no screen before a game, and no other game, loads the rules of a game', () => {
  const html = `${HTML}
    <meta name="staged:navigation" content="/assets/space-abcdefgh.js">`;
  const chunk = (path: string, imports: string[] = []) => ({
    path: `assets/${path}.js`,
    bytes: 1,
    imports: imports.map((name) => `assets/${name}.js`),
  });
  const violations = (space: string[], pong: string[]) =>
    gameRuleViolations(
      [
        ...WITHIN,
        chunk('space-abcdefgh', space),
        chunk('space-state-abcdefgh'),
        chunk('chess-game-a-cdefgh'),
        chunk('chess-game-client-abcdefgh', ['chess-game-a-cdefgh']),
        chunk('pong-game-abcdefgh', pong),
      ],
      html,
      ['chess-game', 'pong-game']
    );
  expect(violations(['space-state-abcdefgh'], [])).toEqual([]);
  expect(violations(['pong-game-abcdefgh'], [])).toEqual([
    expect.stringContaining('pong-game rules load with the opening'),
  ]);
  expect(violations([], ['chess-game-a-cdefgh'])).toEqual([
    expect.stringContaining('pong-game rules import the chess-game chunk'),
  ]);
  expect(gameRuleViolations(WITHIN, html, ['chess-game'])).toEqual([
    'Missing the rules chunk of chess-game',
  ]);
});

test('growth of the opening document, the application chunk or a deferred chunk each names its budget and the overshoot', () => {
  const grown = WITHIN.map((file) =>
    file.path === 'assets/vendor-b.js' ? { ...file, bytes: 900_000 } : file
  );
  const [opening] = bundleBudgetViolations(grown, HTML);
  expect(opening).toContain('opening document');
  expect(opening).toContain('exceeds the 1100000 byte budget by 160000');

  const heavyMain = WITHIN.map((file) =>
    file.path === 'assets/main-d.js' ? { ...file, bytes: 1_600_000 } : file
  );
  expect(bundleBudgetViolations(heavyMain, HTML)[0]).toContain(
    'application chunk'
  );

  const heavyLazy = [...WITHIN, { path: 'assets/big-f.js', bytes: 700_000 }];
  expect(bundleBudgetViolations(heavyLazy, HTML)[0]).toContain(
    'single deferred chunk (assets/big-f.js): 700000 bytes'
  );
});

test('every violation says what to do instead of raising the budget', () => {
  const [violation] = bundleBudgetViolations(
    [{ path: 'assets/index-a.js', bytes: 2_000_000 }],
    HTML
  );
  expect(violation).toContain('lazy-load');
  expect(BUNDLE_BUDGETS.every((budget) => budget.maxBytes > 0)).toBe(true);
});

test('static chunk imports are the ones a chunk needs before it runs, never its lazy ones', () => {
  expect(
    staticChunkImports(
      'import"./rolldown-runtime-a.js";import{t as e}from"./solid-b.js";const x=()=>import("./lazy-c.js");export{e}'
    )
  ).toEqual(['assets/rolldown-runtime-a.js', 'assets/solid-b.js']);
});

// regression: game-board-in-startup-chunk
test('a chunk the application chunk imports statically counts toward startup, a lazy one does not', () => {
  const heavyShared = WITHIN.map((file) =>
    file.path === 'assets/shared-g.js' ? { ...file, bytes: 1_800_000 } : file
  );
  const [violation] = bundleBudgetViolations(heavyShared, HTML);
  expect(violation).toContain('startup closure');
  expect(violation).toContain('exceeds the 2700000 byte budget by 300000');
  const lazyOnly = heavyShared.map((file) =>
    file.path === 'assets/main-d.js'
      ? { ...file, imports: ['assets/vendor-b.js'] }
      : file
  );
  expect(
    bundleBudgetViolations(lazyOnly, HTML).filter((text) =>
      text.includes('startup closure')
    )
  ).toEqual([]);
});

test('startup code counts the opening document, boot chunks, and their preloaded CSS against the 2 MB SLO', () => {
  const preloads = dynamicChunkPreloads(
    'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/main-d.js","assets/main-d.css","assets/unused.css","assets/lazy-z.js"])))=>i.map(i=>d[i]);const raw=()=>import(`./bare-a.js`),load=()=>p(()=>import(`./main-d.js`).then(e=>e.t),__vite__mapDeps([0,1])),lazy=()=>p(async()=>{let{x:e}=await import(`./lazy-z.js`);return{default:e}},__vite__mapDeps([3,2]));'
  );
  expect(preloads).toEqual({
    'assets/main-d.js': ['assets/main-d.js', 'assets/main-d.css'],
    'assets/lazy-z.js': ['assets/lazy-z.js', 'assets/unused.css'],
  });
  const files = [
    { path: 'assets/index-a.js', bytes: 250_000, preloads },
    { path: 'assets/vendor-b.js', bytes: 100_000 },
    { path: 'assets/index-c.css', bytes: 110_000 },
    {
      path: 'assets/main-d.js',
      bytes: 1_100_000,
      imports: ['assets/vendor-b.js'],
    },
    { path: 'assets/main-d.css', bytes: 200_000 },
    {
      path: 'assets/app-subs-boot-y.js',
      bytes: 50_000,
      imports: ['assets/vendor-b.js'],
    },
    {
      path: 'assets/app-subs-mutations-z.js',
      bytes: 400_000,
    },
    {
      path: 'assets/create-local-sync-engine-x.js',
      bytes: 250_000,
      imports: ['assets/vendor-b.js'],
    },
    { path: 'assets/unused.css', bytes: 900_000 },
  ];
  expect(startupCodeBudgetBytes(files, HTML)).toBe(2_060_000);
  const violations = bundleBudgetViolations(files, HTML);
  expect(violations.some((v) => v.includes('startup code'))).toBe(true);
  expect(
    violations.some((v) =>
      v.includes('exceeds the 2000000 byte budget by 60000')
    )
  ).toBe(true);
});

test('opening stages count every group, stylesheet and static dependency once, even after chunk renames', () => {
  const html = `${HTML}
    <meta name="opening-stages" content="/assets/vendor-b.js /assets/new-boot.js,/assets/boot.css /assets/late.js">
    <meta name="staged:navigation" content="/assets/lazy-e.js,/assets/late.js">
    <meta name="staged:game-plugins" content="/assets/board.js">`;
  const files = [
    ...WITHIN,
    {
      path: 'assets/new-boot.js',
      bytes: 20_000,
      imports: ['assets/vendor-b.js', 'assets/support.js'],
    },
    { path: 'assets/boot.css', bytes: 10_000 },
    { path: 'assets/late.js', bytes: 8_000, imports: ['assets/support.js'] },
    { path: 'assets/support.js', bytes: 7_000, imports: ['assets/leaf.js'] },
    { path: 'assets/leaf.js', bytes: 5_000 },
    { path: 'assets/board.js', bytes: 500_000 },
  ];
  expect(openingDocumentPaths(html)).toEqual(openingDocumentPaths(HTML));
  expect(startupCodeBudgetBytes(files, html)).toBe(2_010_000);
  expect(bundleBudgetViolations(files, html)).toEqual([
    expect.stringContaining('exceeds the 2000000 byte budget by 10000'),
  ]);
});

const staticImportOf = (specifier: string) =>
  new RegExp(`from ['"]${specifier}['"]`);
const startupImportChecks: readonly {
  readonly file: string;
  readonly forbiddenStaticImport: RegExp;
}[] = [
  {
    file: 'product/spaces/spaces-client/src/hosting-invite.tsx',
    forbiddenStaticImport: staticImportOf(
      '@product/permissions-client/denial-modal'
    ),
  },
  {
    file: 'platform/ui/ui-client/src/app-router/index.tsx',
    forbiddenStaticImport:
      /from ['"]\.\.\/pending-navigation-provider\/index['"]/,
  },
  {
    file: 'platform/ui/design-system-client/src/application-host.tsx',
    forbiddenStaticImport: staticImportOf(
      '@platform/ui-client/pending-navigation-provider'
    ),
  },
  {
    file: 'platform/ui/ui-client/src/app-frame/index.tsx',
    forbiddenStaticImport: /from ['"]\.\.\/dismissible-top-banner\/index['"]/,
  },
  {
    file: 'product/app-shell/app-root-client/src/app-update-required.tsx',
    forbiddenStaticImport: /from ['"]\.\/app-update-required-view['"]/,
  },
  {
    file: 'product/app-shell/app-root-client/src/sync-engine-ready-tree.tsx',
    forbiddenStaticImport: staticImportOf(
      '@product/auth-client/signed-out-notice-banner'
    ),
  },
  {
    file: 'product/app-shell/app-root-client/src/app-ui-provider.tsx',
    forbiddenStaticImport: /from ['"]\.\/app-commands['"]/,
  },
  {
    file: 'platform/ui/dinosaur-pet-client/src/model.tsx',
    forbiddenStaticImport: /from ['"]\.\/(?:display|stage|thumbnail)['"]/,
  },
  {
    file: 'platform/ui/dinosaur-pet-client/src/renderer.ts',
    forbiddenStaticImport: /from ['"]\.\/(?:display|stage|thumbnail)['"]/,
  },
  {
    file: 'product/spaces/spaces-client/src/space-screen-chrome.tsx',
    forbiddenStaticImport: staticImportOf(
      '@product/profile-shared/profile-dicebear'
    ),
  },
];

test('startup shell modules defer non-opening modals, banners and command palette commands', () => {
  const repoRoot = resolve(import.meta.dirname, '../../..');
  for (const check of startupImportChecks) {
    const source = readFileSync(resolve(repoRoot, check.file), 'utf8');
    expect(source, `${check.file} must defer non-opening surface`).not.toMatch(
      check.forbiddenStaticImport
    );
  }
});

test('chunkImportCycles accepts acyclic graphs and detects 2-node and 3-node static import cycles', () => {
  expect(chunkImportCycles(WITHIN)).toEqual([]);

  const twoCycle = chunkImportCycles([
    { path: 'assets/a.js', bytes: 100, imports: ['assets/b.js'] },
    { path: 'assets/b.js', bytes: 100, imports: ['assets/a.js'] },
  ]);
  expect(twoCycle).toEqual([
    'Circular static chunk import: assets/a.js -> assets/b.js -> assets/a.js',
  ]);

  const threeCycle = chunkImportCycles([
    { path: 'assets/entry.js', bytes: 100, imports: ['assets/x.js'] },
    { path: 'assets/x.js', bytes: 100, imports: ['assets/y.js'] },
    { path: 'assets/y.js', bytes: 100, imports: ['assets/z.js'] },
    { path: 'assets/z.js', bytes: 100, imports: ['assets/x.js'] },
  ]);
  expect(threeCycle).toEqual([
    'Circular static chunk import: assets/x.js -> assets/y.js -> assets/z.js -> assets/x.js',
  ]);
});

// regression: release-build-over-startup-budget-after-checks-passed
test('a build without the release configuration cannot fill the startup budget the release is held to', () => {
  const startup = (bytes: number) => [{ path: 'assets/main-d.js', bytes }];
  const checked = (bytes: number) =>
    bundleBudgetViolations(
      startup(bytes),
      '',
      budgetsWithoutReleaseConfiguration().filter((budget) =>
        budget.name.startsWith('startup code')
      )
    );
  expect(checked(1_998_000)).toEqual([]);
  expect(checked(1_999_403)).toHaveLength(1);
  expect(
    bundleBudgetViolations(
      startup(2_000_000),
      '',
      BUNDLE_BUDGETS.filter((budget) => budget.name.startsWith('startup code'))
    )
  ).toEqual([]);
});

test('boot.js static closure stays isolated from full-browser-runtime and opening framework chunks', () => {
  const lean = [
    ...WITHIN,
    {
      path: 'assets/boot-a1.js',
      bytes: 7_000,
      imports: ['assets/opening-recovery-b2.js'],
    },
    { path: 'assets/opening-recovery-b2.js', bytes: 9_000, imports: [] },
  ];
  expect(bundleBudgetViolations(lean, HTML)).toEqual([]);

  const bloated = [
    ...WITHIN,
    {
      path: 'assets/boot-a1.js',
      bytes: 7_000,
      imports: ['assets/full-browser-runtime-c3.js'],
    },
    { path: 'assets/full-browser-runtime-c3.js', bytes: 185_000, imports: [] },
  ];
  const [violation] = bundleBudgetViolations(bloated, HTML);
  expect(violation).toContain('boot closure');
  expect(violation).toContain('192000 bytes exceeds the 120000 byte budget');
});

test('the live application must reference the actor host and emit the sync and game actors', () => {
  const path = 'assets/actor-worker-boot-Jx12_t-4.js';
  const actorBoot = actorBootReference(`const url = "/${path}"`);
  const runtime = {
    path: 'assets/full-browser-runtime-a.js',
    bytes: 1,
    actorBoot,
  };
  const workers = [
    { path, bytes: 1 },
    ...[
      'sync-post',
      'sync-wire',
      'sync-decode',
      'space-room',
      'match-room',
      'pong-simulation',
      'light-cycles-simulation',
    ].map((name) => ({ path: `assets/${name}.actor-abc.js`, bytes: 1 })),
  ];
  expect(actorBundleViolations([...workers, runtime], HTML)).toEqual([]);
  expect(actorBundleViolations(workers, HTML)).toHaveLength(1);
  expect(
    actorBundleViolations([runtime, ...workers.slice(1)], HTML)
  ).toHaveLength(1);
  expect(
    actorBundleViolations([runtime, ...workers.slice(0, -1)], HTML)
  ).toEqual(['Missing bundled actor light-cycles-simulation']);
});

test('a chunk that loads another by its steady name counts the file the page points at', () => {
  const names = builtChunkNames(
    '<script type="importmap">{"imports":{"/assets/board-steady12.js":"/assets/board-aaaaaaaa.js"}}</script>'
  );
  const screen = withBuiltNames(
    {
      path: 'assets/screen-a.js',
      bytes: 1,
      imports: ['assets/board-steady12.js', 'assets/plain-b.js'],
      preloads: { 'assets/board-steady12.js': ['assets/board-steady12.js'] },
    },
    names
  );
  expect(screen.imports).toEqual([
    'assets/board-aaaaaaaa.js',
    'assets/plain-b.js',
  ]);
  expect(screen.preloads).toEqual({
    'assets/board-aaaaaaaa.js': ['assets/board-aaaaaaaa.js'],
  });
  expect(builtChunkNames('<title>No names</title>').size).toBe(0);
});

test('a chunk that loads a file the build did not write is reported', () => {
  const board = { path: 'assets/board-aaaaaaaa.js', bytes: 1 };
  const screen = (path: string) => ({
    path: 'assets/screen-a.js',
    bytes: 1,
    imports: [path],
  });
  expect(missingChunks([board, screen(board.path)])).toEqual([]);
  expect(missingChunks([board, screen('assets/board-steady12.js')])).toEqual([
    'assets/screen-a.js loads assets/board-steady12.js, which the build did not write',
  ]);
});
