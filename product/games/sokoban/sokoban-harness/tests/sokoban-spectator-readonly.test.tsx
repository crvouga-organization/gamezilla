import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { SokobanPlayerView } from '@product/sokoban-client/sokoban-player';
import { sokobanPuzzleContent } from '@product/sokoban-shared/sokoban-puzzle-content';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

const CORRIDOR = JSON.stringify({ format: 1, rows: ['#@$ .'] });

test('a spectating Sokoban player ignores keyboard moves and never queues or emits actions', () => {
  const start = sokobanPuzzleContent.rules.initial(CORRIDOR);
  if (!start.accepted) throw new Error('corridor refused');
  const actions: string[] = [];
  const time = createHarnessClock();

  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
        <SokobanPlayerView
          definition={CORRIDOR}
          state={start.state}
          disabled
          readOnly
          onAction={(action) => actions.push(action)}
          onReturnToLibrary={() => undefined}
        />
      </ThemeProvider>
    </ClockProvider>
  ));

  const board = screen.getByTestId('sokoban-board');
  for (let i = 0; i < 6; i += 1) {
    fireEvent.keyDown(board, { key: 'ArrowRight' });
  }
  flush();

  expect(actions).toEqual([]);
  expect(screen.queryByTestId('sokoban-refusal')).toBeNull();
});
