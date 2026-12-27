import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = (file: string): string =>
  readFileSync(join(import.meta.dirname, file), 'utf8');

const FIXED_STAGE = source(
  '../../../play/game-ui-client/src/game-session-layout/fixed-stage.module.css'
);
const RAIL = source(
  '../../../play/game-ui-client/src/game-session-layout/side-rail.module.css'
);
const PATH_GRID = source(
  '../../../play/game-board-ui-client/src/path-grid-board/path-grid-board.module.css'
);

// regression: game-heading-clips-title-and-badge
test('headings reserve a stable slot with room for title and facts', () => {
  expect(RAIL).toContain('flex: 0 0 var(--game-heading-room, 3.5rem);');
  expect(FIXED_STAGE).toContain('--game-heading-room: 1.75rem;');
  expect(RAIL).toContain('align-content: center');
  expect(RAIL).toContain('white-space: nowrap');
  expect(RAIL).toContain('text-overflow: ellipsis');
});

// regression: puzzle-commands-clip-labels-on-phones
test('narrow command labels can wrap inside the shared controls', () => {
  const css = source(
    '../../../../platform/ui/ui-client/src/bottom-action-bar/bottom-action-bar.module.css'
  );
  expect(css).toContain('white-space: normal');
  expect(css).toContain('overflow-wrap: anywhere');
});

// regression: solved-card-under-board-pins
test('a path board keeps its pins and cables inside its own layer, under any card over it', () => {
  expect(PATH_GRID).toMatch(/\.board \{[^}]*isolation: isolate;/);
});

// regression: puzzle-actions-below-the-fold
test('the fixed grid keeps controls below the board in their own reserved row', () => {
  const layout = source(
    '../../../play/game-ui-client/src/game-session-layout/game-session-layout.module.css'
  );
  expect(layout.replace(/\s+/g, ' ')).toContain(
    'grid-template-rows: minmax(0, auto) minmax(0, auto) minmax(var(--status-room), 1fr) var(--board-room) var(--controls-room);'
  );
  expect(layout).toContain(
    '--board-room: max(0px, 100cqb - var(--rail-room) - var(--controls-room));'
  );
  expect(layout.replace(/\s+/g, ' ')).toContain(
    '&:not(:has([data-has-status], [data-has-history])) { --status-room: 0px; [data-screen="game-lesson"] & { grid-template-rows: minmax(0, auto) minmax(0, auto) minmax(0, auto) minmax(var(--board-room), 1fr) var(--controls-room);'
  );
  expect(RAIL).toContain('grid-area: 4 / 1;');
  expect(RAIL).toContain('grid-area: 5 / 1;');
  expect(FIXED_STAGE).toContain('grid-template: subgrid / subgrid;');
});

test('the warehouse board keeps its controls beneath the puzzle result overlay', () => {
  const warehouse = source(
    '../../../games/sokoban/sokoban-board-client/src/warehouse.module.css'
  );
  expect(warehouse).toMatch(
    /\[data-board-theme="warehouse"\]\[data-size\] \{[^}]*isolation: isolate;/
  );
});

const PAIRED_PANELS = source(
  '../../../../platform/ui/ui-client/src/paired-panels/paired-panels.module.css'
);

// regression: issue-2143-paired-boards-stretch-across-wide-window
test('side-by-side paired panels have a max width and sit next to each other on a wide window', () => {
  for (const marker of [
    '@container (min-width: 44rem)',
    '@container (min-width: 48rem)',
  ]) {
    const block = PAIRED_PANELS.slice(PAIRED_PANELS.indexOf(marker));
    const pair = block.slice(block.indexOf('{') + 1, block.indexOf('}'));
    expect(pair).toContain('minmax(0, var(--paired-panel-max))');
    expect(pair).toContain('justify-content: center;');
    expect(pair).not.toContain('1fr');
  }
  expect(PAIRED_PANELS).toMatch(/:first-of-type \{\s*justify-items: end;/);
  expect(PAIRED_PANELS).toMatch(/:last-of-type \{\s*justify-items: start;/);
});

// regression: solving-a-puzzle-pushes-the-move-line-aside
test("on a phone the result's facts follow the line, so the moves stay put", () => {
  const css = source(
    '../../../play/game-ui-client/src/puzzle-screen/puzzle-screen.module.css'
  );
  expect(css).toMatch(
    /\.record \{\s*flex-direction: row;[\s\S]*?& > \.info \{\s*order: 1;\s*\}/
  );
});

// regression: github-3559-frame-rate-very-low
test('a deadlocked warehouse crate pulses a few times then rests, never forever', () => {
  const warehouse = source(
    '../../../games/sokoban/sokoban-board-client/src/warehouse.module.css'
  );
  const rule = /animation:\s*warehouse-deadlock[^;]*;/.exec(warehouse)?.[0];
  expect(rule).toBeDefined();
  expect(rule).not.toContain('infinite');
  expect(rule).toMatch(/\s\d+;$/);
});
