import { expect, test } from 'bun:test';
import { posix } from 'node:path';
import ts from 'typescript';
import {
  indexedStoryEntries,
  storyExportErrors,
  storyExports,
} from '../scripts/storybook-contracts';

const harness = 'product/developer-tools/storybook-harness/';
const board = 'product/play/board-client/src/view.stories.tsx';
const game = 'product/play/game-client/src/view.stories.tsx';
const old = 'product/play/old.stories.tsx';
const files = [
  { path: board, exports: ['Start', 'GameOver'] },
  { path: game, exports: ['Start'] },
];
const start = {
  id: 'start',
  name: 'Play a game',
  type: 'story',
  title: 'Board',
  importPath: posix.relative(harness, board),
  exportName: 'Start',
};
const end = { ...start, id: 'end', exportName: 'GameOver' };
const other = {
  ...start,
  id: 'other',
  importPath: posix.relative(harness, game),
};

function failures(entries: Record<string, unknown>) {
  return storyExportErrors(files, indexedStoryEntries({ entries }, harness));
}

function exported(text: string) {
  return storyExports(
    ts.createSourceFile('view.stories.tsx', text, ts.ScriptTarget.Latest, true)
  );
}

test('CSF contracts include explicit value aliases and functions but exclude types and default metadata', () => {
  expect(
    exported(`
    export default { component: Board };
    const local = {};
    export const Start = {}, GameOver = {};
    export { local as Preview, type Options };
    export type { Settings } from './types';
    export function Loading() { return null; }
  `)
  ).toEqual(['Start', 'GameOver', 'Preview', 'Loading']);
  expect(() => exported('export * from "./other";')).toThrow(
    'explicit named exports'
  );
  expect(() => exported('export const { Start } = stories;')).toThrow(
    'named identifiers'
  );
});

test('same-named stories in different packages match by file and export, regardless of display name or index order', () => {
  const docs = { ...start, type: 'docs', id: 'docs' };
  expect(failures({ docs, other, end, start })).toEqual([]);
});

test('a partially indexed source fails even with documentation naming its missing export', () => {
  const docs = { ...end, type: 'docs', id: 'docs' };
  expect(failures({ start, other, docs })).toEqual([
    `${board}: missing indexed stories: GameOver`,
  ]);
});

test('duplicate IDs for one export cannot replace a missing story at the same total count', () => {
  const copy = { ...start, id: 'copy', name: 'Another name' };
  expect(failures({ start, copy, other })).toEqual([
    `${board}: unexpected or duplicate indexed story Start`,
    `${board}: missing indexed stories: GameOver`,
  ]);
});

test('a moved export or a stale source file is rejected even if all expected names exist', () => {
  const moved = { ...end, importPath: other.importPath };
  expect(failures({ start, end: moved, other })).toEqual([
    `${game}: unexpected or duplicate indexed story GameOver`,
    `${board}: missing indexed stories: GameOver`,
  ]);
  const stale = {
    ...start,
    id: 'stale',
    importPath: posix.relative(harness, old),
  };
  expect(failures({ start, end, other, stale })).toEqual([
    `${old}: unexpected or duplicate indexed story Start`,
  ]);
});

test('missing or malformed export identity cannot fall back to a matching display name', () => {
  for (const exportName of [undefined, ' ', 1]) {
    const broken = { ...end, name: 'GameOver', exportName };
    expect(failures({ start, end: broken, other })).toEqual([
      `${board}: missing Storybook exportName`,
      `${board}: missing indexed stories: GameOver`,
    ]);
  }
});

test('empty or duplicate source declarations and malformed index records fail closed', () => {
  expect(storyExportErrors([], [])).toContain('No CSF story files found');
  for (const names of [[], ['Start', 'Start']]) {
    expect(storyExportErrors([{ path: board, exports: names }], [])).toContain(
      `${board}: missing or duplicate CSF story exports`
    );
  }
  expect(() => failures({ start, end, alias: other })).toThrow(
    'malformed story entry for alias'
  );
  expect(() => failures({ start: { ...start, type: 'unknown' } })).toThrow(
    'malformed story entry for start'
  );
  expect(() => indexedStoryEntries({ entries: [] }, harness)).toThrow(
    'no entries object'
  );
});
