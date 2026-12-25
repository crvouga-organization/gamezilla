import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import type { Plugin } from 'vite';
import { configureDocgen, type DocgenSources } from '../storybook/docgen.ts';

type Scope = { include?: RegExp; exclude: RegExp | RegExp[] };

const root = mkdtempSync(join(tmpdir(), 'storybook-docgen-'));

afterAll(() => removeTree(root));

function documented(
  owner: keyof DocgenSources,
  directory: string
): (file: string) => boolean {
  const files = {
    'board.tsx': 'export function Board() {}',
    'board.stories.tsx':
      "import { Board } from './board';\nimport { Sample } from './board.example';",
    'board.example.tsx': 'export function Sample() {}',
    'board-square.tsx': 'export function BoardSquare() {}',
    'session.tsx': 'export default function Session() {}',
  };
  for (const [name, source] of Object.entries(files)) {
    const file = join(root, directory, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, source);
  }
  const id: Scope = { exclude: /\.stories\./ };
  const transform = { filter: { id }, handler() {} };
  const plugin: Plugin = { name: 'storybook:solid-component-meta', transform };
  configureDocgen(plugin, {
    components: [],
    features: [],
    [owner]: [join(root, directory)],
  });
  const scope: Scope = transform.filter.id;
  return (name) => {
    const file = join(root, directory, name);
    return (
      scope.include?.test(file) === true &&
      ![scope.exclude].flat().some((pattern) => pattern.test(file))
    );
  };
}

const directory = 'product/games/board/board-client/src';

test('a component package documents every module but its previews', () => {
  const has = documented('components', directory);
  expect(has('board.tsx')).toBe(true);
  expect(has('board-square.tsx')).toBe(true);
  expect(has('board.example.tsx')).toBe(false);
  expect(has('board.stories.tsx')).toBe(false);
});

test('a feature package documents only the components its stories import', () => {
  const has = documented('features', directory);
  expect(has('board.tsx')).toBe(true);
  expect(has('board-square.tsx')).toBe(false);
  expect(has('session.tsx')).toBe(false);
  expect(has('board.example.tsx')).toBe(false);
  expect(has('board.stories.tsx')).toBe(false);
});
