import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { TileRack } from '@product/game-board-ui-client/tile-rack';
import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

test('a rack keeps the mark its stylesheet uses once its tiles can no longer be placed', () => {
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <TileRack
        label="Your tiles"
        testId="finished-rack"
        tiles={[]}
        onActivate={() => undefined}
      />
    </ThemeProvider>
  ));
  const [, mark] =
    /:where\(\[([\w-]+)\]\)\[data-component="TileRack"\]/.exec(
      readFileSync(
        join(
          import.meta.dirname,
          '../../../play/game-board-ui-client/src/word-tile-workbench/word-tile-workbench.module.css'
        ),
        'utf8'
      )
    ) ?? [];
  expect(mark).toBeDefined();
  expect(screen.getByTestId('finished-rack').hasAttribute(mark ?? '')).toBe(
    true
  );
});
