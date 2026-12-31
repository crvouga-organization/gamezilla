import { expect, test } from 'bun:test';
import ts from 'typescript';
import {
  affectedStories,
  dependency,
  lazyImports,
  moduleId,
  previewImpactTargets,
  publicBindings,
  reExports,
  storyReachability,
  testingEntrypoint,
} from '../scripts/storybook-graph';

const directory = 'platform/ui/ui-client/src/';
const parse = (text: string) =>
  ts.createSourceFile(
    'source.tsx',
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );

test('stories reach shared examples and cyclic dependencies by path, never by basename', () => {
  const one = directory + 'first/view.stories.tsx';
  const two = directory + 'second/view.stories.tsx';
  const common = moduleId(directory + 'shared.example.tsx');
  const control = moduleId(directory + 'control.tsx');
  const graph = new Map([
    [moduleId(one), new Set([dependency(one, '../shared.example', new Map())])],
    [common, new Set([control])],
    [control, new Set([common])],
  ]);
  const reached = storyReachability([one, two], graph);
  expect(reached.get(control)).toEqual([one]);
  expect(reached.get(common)).toEqual([one]);
});

test('PR coverage includes transitive consumers and falls back for unknown or shared changes', () => {
  const source = 'product/play/game-menu-client/src/menu.tsx';
  const story = directory + 'panel.stories.tsx';
  const reached = new Map([
    [moduleId(source), [story]],
    [moduleId(story), [story]],
  ]);
  expect(affectedStories([source, story], reached)).toEqual([story]);
  expect(
    affectedStories(
      [source, 'product/play/game-menu-client/src/deleted.tsx'],
      reached
    )
  ).toEqual([]);
  expect(affectedStories([source, directory + 'shared.tsx'], reached)).toEqual(
    []
  );
});

test('PR coverage ignores non-Storybook files, scopes component modules and CSS modules, and fails closed on global inputs', () => {
  const feature = 'product/play/how-to-play-client/src/tour.tsx';
  const component = 'product/play/game-ui-client/src/game-tile/index.tsx';
  const cssModule =
    'product/play/game-ui-client/src/game-tile/game-tile.module.css';
  const shellExample = 'apps/stack/src/storybook-shell.example.tsx';
  const featureStory = 'product/play/how-to-play-client/src/tour.stories.tsx';
  const tileStory =
    'product/play/game-ui-client/src/game-tile/game-tile.stories.tsx';
  const reached = new Map([
    [moduleId(feature), [featureStory]],
    [moduleId(component), [tileStory]],
    [moduleId(cssModule), [tileStory]],
    [moduleId(shellExample), [featureStory, tileStory]],
  ]);
  expect(
    affectedStories(
      [
        feature,
        'product/play/how-to-play-client/tests/tour.test.ts',
        'product/play/how-to-play-client/src/tour.test.tsx',
        'product/play/specs/tour.feature',
        'docs/guide.md',
        'product/play/game-session-server/src/session.ts',
        'platform/testing/bun-test-solid-client/src/babel.config.cjs',
        'apps/client/src/main.tsx',
        '.github/workflows/verify-pr.yml',
      ],
      reached
    )
  ).toEqual([featureStory]);
  expect(affectedStories([component, cssModule], reached)).toEqual([tileStory]);
  expect(affectedStories([shellExample], reached)).toEqual([
    featureStory,
    tileStory,
  ]);
  for (const globalChange of [
    'platform/ui/ui-client/src/theme.css',
    'platform/ui/ui-shared/src/design-tokens.json',
    'product/app-shell/app-shell-vite-server/src/design-system-plugins.ts',
    'product/developer-tools/storybook-harness/storybook/preview.tsx',
    'apps/stack/src/storybook-preview.example.tsx',
    'apps/client/public/favicon.ico',
    '.github/workflows/verify-ui-quality.yml',
    'bun.lock',
  ])
    expect(affectedStories([feature, globalChange], reached)).toEqual([]);
});

test('reExports and previewImpactTargets capture barrel forwards and Storybook preview decorators', () => {
  expect(
    reExports(
      parse(
        "export * from './all'; export { A, type B } from './named'; export type { C } from './types'; export { type D } from './only-type';"
      )
    )
  ).toEqual(['./all', './named']);
  expect(
    previewImpactTargets(
      'product/play/how-to-play-client/src/tour.stories.tsx',
      'export default { parameters: { appRouter: true } };'
    )
  ).toEqual([
    moduleId('product/developer-tools/storybook-harness/storybook/preview.tsx'),
    moduleId('apps/stack/src/storybook-preview.example.tsx'),
  ]);
  expect(
    previewImpactTargets(
      'product/play/game-matchmaking-client/src/matchmaking-screen-view.example.tsx',
      'export const params = { appRouter: true, catalogLesson: true };'
    )
  ).toEqual([
    moduleId('apps/stack/src/storybook-preview.example.tsx'),
    moduleId(
      'product/game-catalog/game-plugins-client/src/game-menu-preview.example.tsx'
    ),
  ]);
});

test('renamed entrypoints and forwarded exports resolve only the imported value', () => {
  const name = '@platform/ui-client/board';
  const resolve = publicBindings(
    [
      {
        path: directory + 'public.ts',
        ast: parse(
          "export { Play as Turn, type Layout } from './play'; export { Other } from './other';"
        ),
      },
    ],
    new Map([[name, directory + 'public.ts']])
  );
  expect(resolve('test.ts', { module: name, name: 'Turn' })).toEqual({
    module: '@platform/ui-client/play',
    name: 'Play',
  });
  expect(resolve('test.ts', { module: name, name: 'Layout' }).module).toBe(
    '@platform/ui-client/public'
  );
});

test('lazy imports require a literal module target', () => {
  expect(
    lazyImports(
      parse("const a = () => import('./details'); const b = () => import(key);")
    )
  ).toEqual([{ name: '*', module: './details' }]);
});

test('test-only entrypoints require a declared test target and a harness consumer', () => {
  const name = '@platform/ui-client/testing/actors';
  const targets = new Map([[name, 'platform/ui/ui-client/tests/actors.ts']]);
  const testFile = 'product/developer-tools/storybook-harness/src/play.ts';
  expect(testingEntrypoint(testFile, name, targets)).toBe(true);
  expect(
    testingEntrypoint(
      'platform/testing/ui-testing-solid-dom-client/src/dom-query.ts',
      name,
      targets
    )
  ).toBe(true);
  expect(
    testingEntrypoint('product/play/chat-client/src/chat.tsx', name, targets)
  ).toBe(false);
  expect(testingEntrypoint(testFile, name, new Map())).toBe(false);
  expect(
    testingEntrypoint(
      testFile,
      name,
      new Map([[name, directory + 'actors.ts']])
    )
  ).toBe(false);
});
