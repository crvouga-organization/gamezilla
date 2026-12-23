import { expect, test } from 'bun:test';
import ts from 'typescript';
import { inventory, screenEvidence } from '../src/inventory';
import type { StoryCatalogEntry } from '../src/scoring';

const base = 'libs/example-client-ts/src/';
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
    importPath: '../../' + csf.fileName,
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
  const addedGaps = screenEvidence(stories, [...files, added]).gaps;
  expect(addedGaps).toHaveLength(1);
  expect(addedGaps[0]).toContain('unregistered#NewScreenView');
});

test('losing one export remains visible with a sibling story and a docs entry', () => {
  const result = screenEvidence(
    [story('empty'), { ...story('long-labels'), type: 'docs' }],
    [csf, screen, nested]
  );
  expect(result.gaps).toHaveLength(1);
  expect(result.gaps[0]).toContain('missing indexed stories LongLabels');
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
  const detachedGaps = screenEvidence(stories, [csf, screen, detached]).gaps;
  expect(detachedGaps).toHaveLength(1);
  expect(detachedGaps[0]).toContain('options#OptionsScreenView');
});

test('production inventory requires variant-specific games and route views even with an empty catalog', () => {
  const result = inventory([]);
  expect(result.games).toContain('word-tiles-3');
  expect(result.games).toContain('sokoban');
  expect(result.gaps).toContain(
    'word-tiles-3: missing game story screens-games-word-tiles-board--three-player-match'
  );
  expect(result.gaps).toContain(
    'libs/profile-client-ts/src/sub-client.tsx: no registered screen for /profile'
  );
  expect(result.routes).toContain(
    '/admin/observatory/synthetic-users/:id/replay'
  );
  expect(result.routes).toContain('/admin/puzzles/:gameId');
  expect(result.routes).toContain('/:gameId/multiplayer');
  expect(result.routes).not.toContain('/client/sql');
  expect(
    result.exclusions.some((entry) =>
      entry.includes('/client/sql is available only')
    )
  ).toBe(true);
  expect(
    result.exclusions.some((entry) =>
      entry.includes('/more/sound redirects to')
    )
  ).toBe(true);
}, 30000);
