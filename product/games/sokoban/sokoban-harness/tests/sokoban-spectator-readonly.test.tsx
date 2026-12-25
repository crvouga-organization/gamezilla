import { afterEach, expect, test } from 'bun:test';
import { SokobanPlayerView } from '@libs/sokoban-client-ts/sokoban-player';
import { sokobanPuzzleContent } from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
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
