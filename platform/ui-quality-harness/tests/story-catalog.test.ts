import { expect, test } from 'bun:test';
import {
  expandVisualScenarios,
  parseShardOutput,
} from '@platform/experience-coverage-harness/manifest';
import { storyCatalog, storyScope } from '../scripts/prepare';
import { fixtureScore, fixtureShard } from './report-fixture';

const story = {
  id: 'components-slider--demo',
  title: 'Components/Slider',
  name: 'Demo',
  type: 'story',
  subtype: 'story',
  importPath: './slider.stories.tsx',
  exportName: 'Demo',
  tags: ['viewport-desktop'],
};
const docs = {
  id: 'components-slider--docs',
  title: story.title,
  name: 'Docs',
  type: 'docs',
  importPath: story.importPath,
  storiesImports: [],
  tags: ['autodocs'],
};
const catalog = (candidate: unknown) =>
  storyCatalog({
    v: 5,
    entries: { [docs.id]: docs, [story.id]: story, extra: candidate },
  });

test('a desktop-only component receives a desktop viewport even outside screen groups', () => {
  const entries = storyCatalog({
    v: 5,
    entries: { [docs.id]: docs, [story.id]: story },
  });
  expect(entries.map((entry) => entry.id)).toEqual([story.id]);
  expect(
    entries.flatMap(expandVisualScenarios).map((view) => view.width)
  ).toEqual([1440]);
  expect(storyScope('all')).toBe('all');
  expect(() => storyScope('al')).toThrow();
});

test('an invalid entry cannot silently disappear from a valid index', () => {
  expect(catalog({ ...story, id: 'extra' })).toHaveLength(2);
  for (const change of [
    { id: 'wrong' },
    { type: 'docs', storiesImports: [] },
    { type: 'unknown' },
    { tags: [3] },
    { tags: null },
    { title: '' },
    { importPath: null },
    { name: 1 },
    { exportName: '' },
  ]) {
    expect(() => catalog({ ...story, id: 'extra', ...change })).toThrow();
  }
  expect(() => catalog(null)).toThrow();
  expect(() => storyCatalog({ v: 5, entries: { [docs.id]: docs } })).toThrow();
  expect(() =>
    storyCatalog({ v: 4, entries: { [story.id]: story } })
  ).toThrow();
});

test('a score requires valid capture dimensions, globals, crops and elapsed time', () => {
  for (const change of [
    { width: 0 },
    { height: -1 },
    { width: 1.5 },
    { crops: 0 },
    { crops: 2.1 },
    { captureMs: 0 },
    { score: -0.001 },
    { score: 1.001 },
    { globals: null },
    { globals: { mode: 7 } },
  ]) {
    const parsed = fixtureShard('1/1', 1000, fixtureScore());
    expect(() =>
      parseShardOutput(
        JSON.stringify({
          ...parsed,
          results: [{ ...fixtureScore(), ...change }],
        })
      )
    ).toThrow();
  }
  const valid = JSON.stringify(fixtureShard('1/1', 1000, fixtureScore()));
  expect(() =>
    parseShardOutput(valid.replace('"width":390', '"width":1e309'))
  ).toThrow();
});
