import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { BoardTransitions } from '@product/game-board-ui-client/disc-drop-board/game-arena.example';
import { cleanup, screen } from '@solidjs/testing-library';
import { afterEach } from 'bun:test';

afterEach(cleanup);

test('board transition stories mount the square and rectangular arenas', () => {
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <BoardTransitions square />
    </ThemeProvider>
  ));
  expect(screen.getByText('Square grid')).toBeDefined();
  cleanup();
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <BoardTransitions square={false} />
    </ThemeProvider>
  ));
  expect(screen.getByText('Drop four')).toBeDefined();
});
