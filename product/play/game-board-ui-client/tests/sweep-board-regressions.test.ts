import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { smallestWholeBoard } from '../src/battleship-target-layout/index';

const src = join(import.meta.dir, '..', 'src');

test('narrow cell-grid palettes switch to two columns so labels stay on one line', async () => {
  const css = await Bun.file(
    join(src, 'cell-grid-palette/cell-grid-palette.module.css')
  ).text();
  expect(css).toMatch(
    /@container cell-grid-palette \(max-width: 290px\)\s*\{\s*\.track\s*\{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/
  );
});

test('word tiles keep single-row actions at 639px and contain More inside short trays', async () => {
  const css = await Bun.file(
    join(src, 'word-tile-workbench/word-tile-controls.module.css')
  ).text();
  const tsx = await Bun.file(
    join(src, 'word-tile-workbench/word-tile-moves.tsx')
  ).text();
  expect(css).toMatch(
    /@container word-room \(min-width: 39rem\) and \(max-width: 45rem\)[\s\S]*?grid-template-columns: 21\.5rem minmax\(0, 1fr\);[\s\S]*?\[data-panel-id="word-moves"\]\s*>\s*\[data-panel-id="word-moves-row"\]/
  );
  expect(tsx).toContain("'word-moves-exchange-row'");
  expect(tsx).toContain("'word-moves-row'");
  expect(css).toMatch(
    /& \.workbench\s*\{\s*position: static;\s*\}[\s\S]*?& \.workbench \[data-panel-id="more"\]\s*\{\s*inset: var\(--ui-space-1\) 0 auto;/
  );
});

test('compact battleship radar keeps cells at least 25px and scrolls within short arenas', async () => {
  expect(
    smallestWholeBoard({ boardWidth: 280, cellWidth: 24, compact: true })
  ).toBeGreaterThanOrEqual(291);
  const css = await Bun.file(
    join(src, 'battleship-target-layout/battleship-target-layout.module.css')
  ).text();
  expect(css).toMatch(
    /@container arena-room \(width < 48rem\) or \(height < 490px\)[\s\S]*?:has\(> \[data-paired-panels\] \.whole\)\s*\{\s*max-block-size: 100cqb;\s*overflow-y: auto;/
  );
  expect(css).toMatch(
    /@container arena-room \(height < 430px\)[\s\S]*?& \.whole \{[\s\S]*?var\(--whole-board-fit, 100%\)/
  );
});

test('hearts card table opens player status once the pass action is no longer offered', async () => {
  const tsx = await Bun.file(join(src, 'card-table/index.tsx')).text();
  expect(tsx).toMatch(
    /passing=\{\s*props\.pass !== undefined &&\s*props\.trick !== true &&\s*props\.action !== undefined\s*\}/
  );
});
