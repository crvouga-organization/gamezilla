import { expect, test } from 'bun:test';
import { posix } from 'node:path';
import {
  expandVisualScenarios,
  formFactorForWidth,
  matchChangedStoryIds as matchStoryChanges,
} from '../src/presets';

const indexed = (path: string) =>
  posix.relative('product/developer-tools/storybook-harness', path);

const fixtures = [
  'product/auth/auth-client',
  'product/play/chess-client',
  'product/play/game-client',
  'product/play/other-client',
  'product/games/pong/pong-client',
  'platform/ui/ui-client',
];
const matchChangedStoryIds = (
  changed: Parameters<typeof matchStoryChanges>[0],
  stories: Parameters<typeof matchStoryChanges>[1]
) =>
  matchStoryChanges(changed, stories, {
    story: (path) =>
      path.startsWith('../')
        ? posix.join('product/developer-tools/storybook-harness', path)
        : path,
    owner: (path) => fixtures.find((fixture) => path.startsWith(fixture + '/')),
  });

test('desktop-only components always have a usable viewport', () => {
  const id = 'components-button--wide';
  const story = { id, tags: ['viewport-desktop', 'viewport-native-height'] };
  expect(expandVisualScenarios(story)).toEqual([
    { width: 1440, height: 900, suffix: '-1440', globals: {} },
  ]);
  expect(expandVisualScenarios({ id }).map((s) => s.width)).toEqual([390]);
  const responsive = expandVisualScenarios({
    id,
    tags: ['viewport-responsive'],
  });
  expect(responsive.map((s) => s.width)).toEqual([390, 1440]);
  const all = expandVisualScenarios({ id: 'layouts-appframe--tabs' });
  expect(all.map((s) => formFactorForWidth(s.width)).sort()).toEqual([
    'desktop',
    'mobile',
    'tablet',
  ]);
});

test('every in-game viewpoint is assigned once for each game and screen size', () => {
  const scenarios = expandVisualScenarios({ id: 'space-in-game--screen' });
  const keys = scenarios.map((s) => s.suffix);
  expect(new Set(keys).size).toBe(70);
  expect(keys).toHaveLength(70);
  for (const width of [390, 1440]) {
    const records = scenarios.filter((s) => s.width === width);
    expect(records).toHaveLength(35);
    for (const game of [
      'chess',
      'light-cycles',
      'battleship',
      'word-tiles',
      'hearts',
    ]) {
      const views = records
        .filter((s) => s.globals['spaceGame'] === game)
        .map((s) => s.globals['spaceViewpoint']);
      expect(new Set(views).size).toBe(7);
      expect(views).toContain('guestHostOffline');
      expect(views).toContain('hostMirror');
    }
  }
});

test('Storybook import paths resolve from the harness when selecting local changes', () => {
  const stories = [
    {
      id: 'a',
      importPath: indexed(
        'product/games/pong/pong-client/src/view.stories.tsx'
      ),
    },
    {
      id: 'b',
      importPath: indexed('platform/ui/ui-client/src/form/form.stories.tsx'),
    },
    { id: 'c', importPath: './product/play/game-client/src/game.stories.tsx' },
  ];
  expect([
    ...matchChangedStoryIds(
      ['product/games/pong/pong-client/src/view.tsx'],
      stories
    ),
  ]).toEqual(['a']);
  expect([
    ...matchChangedStoryIds(
      ['platform\\ui\\ui-client\\src\\theme.ts'],
      stories
    ),
  ]).toEqual(['b']);
  expect([
    ...matchChangedStoryIds(['product/play/game-client/src/game.tsx'], stories),
  ]).toEqual(['c']);
});
