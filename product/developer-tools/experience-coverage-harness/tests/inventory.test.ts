import { expect, test } from 'bun:test';
import { posix } from 'node:path';
import ts from 'typescript';
import { inventory, screenEvidence } from '../src/inventory';
import type { StoryCatalogEntry } from '../src/scoring';

const base = 'product/play/game-menu-client/src/';
function source(name: string, text: string) {
  return ts.createSourceFile(
    base + name + '.tsx',
    text,
    ts.ScriptTarget.Latest,
    true
  );
}
const screen = source(
  'options',
  'export function OptionsScreenView() { return <div/>; }'
);
const nested = source(
  'panel',
  `
  import { OptionsScreenView } from './options';
  export const PanelScreenView = () => <OptionsScreenView/>;
`
);
const csf = source(
  'panel.stories',
  `
  import { PanelScreenView as Panel } from './panel';
  const meta = {id:'screens-panel',component:Panel} satisfies Meta<typeof Panel>;
  export default meta;
  export const Empty = {};
  export const LongLabels = {name:'Custom name'};
`
);
function story(suffix: string): StoryCatalogEntry {
  return {
    id: 'screens-panel--' + suffix,
    title: 'Screens/Panel',
    type: 'story',
    name: 'Custom name',
    tags: [],
    importPath: posix.relative(
      'product/developer-tools/storybook-harness',
      csf.fileName
    ),
  };
}

test('an indexed parent story covers its imported child, but not an unrelated new screen', () => {
  const stories = [story('empty'), story('long-labels')];
  const files = [csf, screen, nested];
  expect(screenEvidence(stories, files).gaps).toEqual([]);
  const added = source(
    'unregistered',
    'export const NewScreenView = () => <div/>;'
  );
  expect(screenEvidence(stories, [...files, added]).gaps).toEqual([
    expect.stringContaining('unregistered#NewScreenView'),
  ]);
});

test('a story for a same-file wrapper covers the screen it renders', () => {
  const session = source(
    'session',
    `
    export function SessionScreenView() { return <div/>; }
    export function PlayBotsScreenView() { return <SessionScreenView/>; }
    export function PlayFriendScreenView() { return <SessionScreenView/>; }
  `
  );
  const bots = source(
    'bots.stories',
    `
    import { PlayBotsScreenView as Bots } from './session';
    const meta = {id:'screens-bots',component:Bots} satisfies Meta<typeof Bots>;
    export default meta;
    export const Empty = {};
  `
  );
  const friends = source(
    'friends.stories',
    `
    import { PlayFriendScreenView as Friends } from './session';
    const meta = {id:'screens-friends',component:Friends} satisfies Meta<typeof Friends>;
    export default meta;
    export const Empty = {};
  `
  );
  const stories: StoryCatalogEntry[] = [
    {
      id: 'screens-bots--empty',
      title: 'Screens/Bots',
      type: 'story',
      name: 'Empty',
      tags: [],
      importPath: posix.relative(
        'product/developer-tools/storybook-harness',
        bots.fileName
      ),
    },
    {
      id: 'screens-friends--empty',
      title: 'Screens/Friends',
      type: 'story',
      name: 'Empty',
      tags: [],
      importPath: posix.relative(
        'product/developer-tools/storybook-harness',
        friends.fileName
      ),
    },
  ];
  expect(screenEvidence(stories, [bots, friends, session]).gaps).toEqual([]);
  expect(
    screenEvidence(stories, [bots, friends, session]).views.has(
      'SessionScreenView'
    )
  ).toBe(true);
});

test('losing one export remains visible with a sibling story and a docs entry', () => {
  const result = screenEvidence(
    [story('empty'), { ...story('long-labels'), type: 'docs' }],
    [csf, screen, nested]
  );
  expect(result.gaps).toEqual([
    expect.stringContaining('missing indexed stories LongLabels'),
  ]);
});

test('a stale index or a type-only import cannot supply screen coverage', () => {
  const stories = [story('empty'), story('long-labels')];
  const missing = screenEvidence(stories, [screen, nested]);
  expect(missing.views.size).toBe(0);
  expect(missing.gaps).toContain(
    csf.fileName + ': indexed story source missing'
  );
  expect(screenEvidence(stories, [csf, screen]).gaps).toContain(
    base + 'panel#PanelScreenView: indexed screen source missing'
  );
  const detached = source(
    'panel',
    nested.text.replace('import {', 'import type {')
  );
  expect(screenEvidence(stories, [csf, screen, detached]).gaps).toEqual([
    expect.stringContaining('options#OptionsScreenView'),
  ]);
});

test('production inventory requires variant-specific games and route views even with an empty catalog', () => {
  const result = inventory([]);
  expect(result.games).toContain('word-tiles-3');
  expect(result.games).toContain('sokoban');
  expect(result.gaps).toContain(
    'word-tiles-3: missing game story screens-games-word-tiles-board--three-player-match'
  );
  expect(result.gaps).toContain(
    'product/profile/profile-client/src/sub-client.tsx: no registered screen for /profile'
  );
  expect(result.routes).toContain('/admin/observatory/live/:sessionId');
  expect(result.routes).toContain('/admin/puzzles/:gameId');
  expect(result.routes).toContain('/:gameId/multiplayer');
  expect(result.routes).not.toContain('/client/sql');
  expect(result.exclusions).toContainEqual(
    expect.stringContaining('/client/sql is available only')
  );
  expect(result.exclusions).toContainEqual(
    expect.stringContaining('/more/sound redirects to')
  );
}, 30000);
