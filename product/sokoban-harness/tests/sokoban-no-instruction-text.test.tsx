import { expect, test } from 'bun:test';
import { SokobanPlayerView as SokobanPlayer } from '@product/sokoban-client/sokoban-player';
import { sokobanPuzzleContent } from '@product/sokoban-shared/sokoban-puzzle-content';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ThemeProvider } from '@platform/ui-client/theme-context';

const CORRIDOR = JSON.stringify({ format: 1, rows: ['#@$ .'] });

test('the board carries no instruction paragraph, on a phone or anywhere', () => {
  const start = sokobanPuzzleContent.rules.initial(CORRIDOR);
  if (!start.accepted) throw new Error('corridor refused');
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
        <SokobanPlayer
          onReturnToLibrary={() => {
            throw new Error('Unexpected navigation');
          }}
          definition={CORRIDOR}
          state={start.state}
          disabled={false}
          onAction={() => undefined}
        />
      </ThemeProvider>
    </ClockProvider>
  ));
  try {
    const board = view.getByTestId('sokoban-board');
    expect(board.getAttribute('aria-describedby')).toBeNull();
    expect(view.container.textContent).not.toMatch(
      /Swipe, tap|arrow keys, W A S D/
    );
  } finally {
    view.unmount();
  }
});
