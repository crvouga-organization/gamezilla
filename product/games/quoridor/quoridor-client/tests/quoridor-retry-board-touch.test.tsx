import { expect, test } from 'bun:test';
import { dirname, join } from 'node:path';

const board = join(
  dirname(
    Bun.resolveSync('@product/quoridor-board-client/position', import.meta.dir)
  ),
  'board.css'
);

test('a retry dialog board fills the dialog and keeps 24px cells on a narrow phone', async () => {
  const css = await Bun.file(board).text();
  expect(css).toContain('[role="dialog"]:has([data-quoridor-mode])');
  expect(css).toContain('padding-inline: var(--ui-space-1);');
  expect(css).toContain(
    '[role="dialog"] [data-component="ScrollViewContent"] > *'
  );
  expect(css).toContain('[role="dialog"] [data-quoridor-surface]');
  expect(css).toContain(
    '[role="dialog"] [data-board-theme="quoridor"][data-fill="true"]'
  );
  expect(css).toMatch(
    /\[role="dialog"\] \[data-board-theme="quoridor"\]\[data-fill="true"\] \{[^}]*min-width:\s*min\(100%, calc\(9 \* 24px \+ 8 \* var\(--ui-space-1\)\)\);[^}]*--quoridor-gap:\s*var\(--ui-space-1\);[^}]*padding:\s*0;/
  );
});
