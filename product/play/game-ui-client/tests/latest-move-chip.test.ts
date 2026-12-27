import { expect, test } from 'bun:test';
import { join } from 'node:path';

const read = (...path: string[]) =>
  Bun.file(join(import.meta.dir, '..', 'src', ...path)).text();

const [stage, rail, moves, bar, dialog, layout] = await Promise.all([
  read('game-session-layout', 'fixed-stage.module.css'),
  read('game-session-layout', 'side-rail.module.css'),
  read('game-move-list', 'game-move-list.module.css'),
  read('game-session-layout', 'command-bar.module.css'),
  read('game-session-layout', 'game-result-dialog.module.css'),
  read('game-session-layout', 'game-session-layout.module.css'),
]);

test('phone turn pills reserve a stable width per mode beside the latest move', () => {
  for (const css of [stage, rail]) {
    const status =
      /\[data-has-history="true"\][^{]*\{[\s\S]*?& > \.status \{([^}]*)\}/.exec(
        css
      );
    expect(status?.[1]).toContain('flex: 0 1 auto');
    expect(status?.[1]).toContain('max-width: 50%');
  }
  expect(stage).toMatch(
    /& > \.status:has\(\[data-turn-pill\]\) \{\s*width: var\(--turn-width, 50%\);/
  );
  expect(layout).toMatch(
    /&\[data-component="PlayBotsContent"\] \{\s*--turn-width: 36%;\s*\}/
  );
});

test('a status sentence outside a turn pill gets the room to end', () => {
  for (const css of [stage, rail])
    expect(css).toMatch(
      /& > \.status:not\(:has\(\[data-turn-pill\]\)\) \{\s*max-width: max\(64%, 14rem\);/
    );
  expect(stage).toMatch(
    /& > \.status:not\(:has\(\[data-turn-pill\]\)\) \{\s*max-width: max\(64%, 14rem\);\s*width: max\(64%, 14rem\);/
  );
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
