import { afterEach, expect, test } from 'bun:test';
import { SokobanEditor } from '@libs/sokoban-client-ts/sokoban-editor';
import { SokobanPlayerView } from '@libs/sokoban-client-ts/sokoban-player';
import { sokobanPuzzleContent } from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';

afterEach(cleanup);

const CORNER_BOARD = JSON.stringify({
  format: 1,
  rows: ['######', '# $@.#', '#    #', '######'],
});

const UNSOLVABLE_CORNER_BOARD = JSON.stringify({
  format: 1,
  rows: ['######', '#$  .#', '#  @ #', '######'],
});

test('shows deadlock warning with visual badge and one-tap Step back recovery', () => {
  const rules = sokobanPuzzleContent.rules;
  const start = rules.initial(CORNER_BOARD);
  if (!start.accepted) throw new Error('Invalid corner board');
  const [history, setHistory] = createSignal([start.state]);
  const current = () => history().at(-1) ?? start.state;
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <ThemeProvider fixedLayout={{ width: 900, height: 800 }}>
        <SokobanPlayerView
          definition={CORNER_BOARD}
          state={current()}
          disabled={false}
          onReturnToLibrary={() => undefined}
          onAction={(action) => {
            const next = rules.apply(CORNER_BOARD, current(), action);
            if (!next.accepted) throw new Error('Move refused');
            setHistory((prev) => [...prev, next.state]);
          }}
          onUndo={
            history().length > 1
              ? () => setHistory((prev) => prev.slice(0, -1))
              : undefined
          }
        />
      </ThemeProvider>
    </ClockProvider>
  ));

  expect(view.queryByTestId('sokoban-deadlock')).toBeNull();
  const board = view.getByTestId('sokoban-board');
  board.focus();
  fireEvent.keyDown(board, { key: 'ArrowLeft' });

  const alert = view.getByTestId('sokoban-deadlock');
  expect(alert.dataset['kind']).toBe('corner');
  expect(alert.textContent).toContain('B2');
  expect(
    view.container.querySelector('[data-deadlocked="true"]')
  ).not.toBeNull();

  fireEvent.click(view.getByTestId('sokoban-deadlock-undo'));
  expect(view.queryByTestId('sokoban-deadlock')).toBeNull();
  expect(view.container.querySelector('[data-deadlocked="true"]')).toBeNull();
});

test('editor reports live solvability and unsolvable deadlock feedback', async () => {
  const [definition, setDefinition] = createSignal(CORNER_BOARD);
  const view = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 1024, height: 800 }}>
      <SokobanEditor
        definition={definition()}
        disabled={false}
        onChange={setDefinition}
      />
    </ThemeProvider>
  ));

  const ready = view.getByTestId('sokoban-ready');
  expect(ready.dataset['state']).toBe('solvable');
  expect(ready.textContent).toContain('Optimal');

  setDefinition(UNSOLVABLE_CORNER_BOARD);
  await Promise.resolve();
  const unsolvable = view.getByTestId('sokoban-ready');
  expect(unsolvable.dataset['state']).toBe('unsolvable');
  expect(unsolvable.textContent).toContain('B2');
});
