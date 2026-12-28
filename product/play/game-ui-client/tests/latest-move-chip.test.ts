import { expect, test } from 'bun:test';
import { join } from 'node:path';

const read = (...path: string[]) =>
  Bun.file(join(import.meta.dir, '..', 'src', ...path)).text();

const [stage, rail, moves, bar, dialog] = await Promise.all([
  read('game-session-layout', 'fixed-stage.module.css'),
  read('game-session-layout', 'side-rail.module.css'),
  read('game-move-list', 'game-move-list.module.css'),
  read('game-session-layout', 'command-bar.module.css'),
  read('game-session-layout', 'game-result-dialog.module.css'),
]);

test('moves and status have separate full-width rows, including short text', async () => {
  expect(stage).toMatch(/\.information \{[^}]*flex-flow: column nowrap;/);
  for (const slot of ['status', 'strip']) {
    expect(stage).toContain('.' + slot + ' {\n  flex: none;\n  width: 100%;');
  }
  const layout = await read('game-session-layout', 'fixed-game-session.tsx');
  expect(layout.indexOf('<HistoryStrip')).toBeGreaterThan(0);
  expect(layout.indexOf('<HistoryStrip')).toBeLessThan(
    layout.indexOf('data-stage-status')
  );

  expect(rail).not.toContain('max-width: 50%');
});

test('the latest move drops its number whole before its words are cut', () => {
  const body =
    moves
      .split('.turn[data-current-turn="true"] {')
      .find((rule) => rule.includes('flex-flow')) ?? '';
  expect(body).toContain('flex-flow: row-reverse wrap');
  expect(body).toContain('max-inline-size: 100cqi');
  expect(body).toContain('overflow: clip');
  expect(body).toMatch(/& > \.number \{\s*order: var\(--move-columns\);/);
  expect(moves).toContain('container: move-strip / inline-size');
});

test('a latest move too long for its chip ends in an ellipsis inside the button', () => {
  const label = /\.moveLabel \{([^}]*)\}/.exec(moves)?.[1] ?? '';
  expect(label).toContain('overflow: hidden');
  expect(label).toContain('text-overflow: ellipsis');
});

test('the result command bar reserves the rematch slot before board tools with matching flex', () => {
  expect(bar).toMatch(
    /:global\(\[data-phase="rematch-available"\]\)::after \{[^}]*order: -1;[^}]*flex: 1 1 0;/
  );
  expect(bar).toMatch(
    /:global\(\[data-phase\]\)\s*>\s*:global\(\s*\.btn:not\(\[data-kind="board-tool"\]\):not\(\[data-bar-overflow="true"\]\)\s*\) \{[^}]*order: -1;[^}]*flex: 1 1 0;/
  );
  expect(bar).toMatch(/& \.primary :global\(\.btn\) \{\s*min-height: 3\.5rem;/);
  expect(dialog).toMatch(
    /\.actions\s+\[data-component="GameActionBar"\]\[data-phase="rematch-available"\]\s*>\s*:global\(\.btn:not\(\[data-kind="board-tool"\]\)\)\s*\{\s*flex-basis:\s*100%;\s*\}/
  );
});

test('a compact turn-layout move strip stays single-row and horizontally scrollable', () => {
  expect(moves).toMatch(
    /\[data-game-slot="history"\]\s*\.list\[data-layout="turn"\] \{[\s\S]*?overflow: auto hidden;[\s\S]*?flex-wrap: nowrap;/
  );
});

test('a tall game history uses the move table and only a shallow strip scrolls sideways', () => {
  expect(moves).toMatch(
    /\[data-game-slot="history"\]:has\(> \.list\) \{\s*container: stage-strip \/ size;/
  );
  const [table, strip] = moves.split('@container stage-strip (height < 7rem)');
  expect(table).toMatch(
    /\.list\[data-layout="table"\] \.turns \{[^}]*display: grid;/
  );
  expect(table).not.toContain('flex-direction: row-reverse;');
  expect(strip).toContain('flex-direction: row-reverse;');
  expect(strip).toContain('container: move-strip / inline-size;');
});

test('puzzle records keep their intrinsic height in the compact history slot', () => {
  expect(stage).toMatch(
    /\.information > \.strip \{[^}]*container: stage-strip \/ inline-size;/
  );
  expect(stage).not.toContain('container: stage-strip / size;');
});

test('the board history marks the current move with text weight and leaves full history styling alone', () => {
  const compact = moves
    .split('[data-game-fixed="true"] [data-game-slot="history"] {')[1]
    ?.split('\n}')[0];
  expect(compact).toContain('font-size: var(--ui-font-size-xs)');
  expect(compact).toContain('color: var(--ui-color-text-secondary)');
  expect(compact).toMatch(
    /\[data-current="true"\] \{[^}]*font-weight: var\(--ui-font-weight-bold\);[^}]*background: transparent;/
  );
  expect(compact).toMatch(
    /\.turn\[data-current-turn="true"\] \{\s*background: transparent;/
  );
});
