import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { SokobanPlayerView } from '@product/sokoban-client/sokoban-player';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';

afterEach(cleanup);

type PlayContext = Parameters<typeof SokobanPlayerView>[0]['context'];

function unreadable(context?: PlayContext): HTMLElement {
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <SokobanPlayerView
        onReturnToLibrary={() => undefined}
        context={context}
        definition="{}"
        state=""
        disabled={false}
        onAction={() => undefined}
      />
    </ThemeProvider>
  ));
  return screen.getByTestId('sokoban-unreadable');
}

test('a pack puzzle can return to its own overview directly from the warning', () => {
  let opened = 0;
  const notice = unreadable({
    kind: 'pack',
    shellOffersWayOn: true,
    onOpenPack: () => {
      opened += 1;
    },
  });
  expect(screen.queryByRole('button', { name: 'More puzzles' })).toBeNull();
  expect(screen.queryByTestId('sokoban-board')).toBeNull();
  fireEvent.click(
    within(notice).getByRole('button', { name: 'Pack overview' })
  );
  expect(opened).toBe(1);
});

// regression: sokoban-unreadable-exit-unnamed
test("an unreadable pack puzzle names the pack card's Pack overview as its way out", () => {
  const notice = unreadable({ kind: 'pack', shellOffersWayOn: true });
  expect(notice.textContent).toBe(
    'This puzzle cannot be opened. Choose another from Pack overview.'
  );
  expect(screen.queryByRole('button', { name: 'More puzzles' })).toBeNull();
});

test('an unreadable playtest sends the author back to the builder', () => {
  expect(
    unreadable({ kind: 'playtest', shellOffersWayOn: true }).textContent
  ).toBe('This draft cannot be opened. Go back to the builder to fix it.');
});

test('a puzzle on its own keeps its own way out', () => {
  expect(unreadable().textContent).toContain('Choose another puzzle.');
  expect(
    screen.getByRole('button', { name: 'More puzzles' })
  ).toBeInTheDocument();
});
