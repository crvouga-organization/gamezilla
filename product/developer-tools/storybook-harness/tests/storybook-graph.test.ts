import { expect, test } from 'bun:test';
import ts from 'typescript';
import {
  affectedStories,
  dependency,
  lazyImports,
  moduleId,
  publicBindings,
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
