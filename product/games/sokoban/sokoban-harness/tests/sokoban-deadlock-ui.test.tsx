import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { SokobanEditor } from '@product/sokoban-client/sokoban-editor';
import { SokobanPlayerView } from '@product/sokoban-client/sokoban-player';
import { sokobanPuzzlePacks } from '@product/sokoban-shared/sokoban-puzzle-packs';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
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

function practice(
  definition: string,
  options: {
    layout?: { width: number; height: number };
    savedMove?: string;
  } = {}
) {
  const rules = sokobanPuzzlePacks.rules;
  const start = rules.initial(definition);
  if (!start.accepted) throw new Error('Invalid practice board');
  const step = (state: string, action: string) => {
    const next = rules.apply(definition, state, action);
    if (!next.accepted) throw new Error('Move refused');
    return next.state;
  };
  const saved = [start.state];
  if (options.savedMove) saved.push(step(start.state, options.savedMove));
  const [history, setHistory] = createSignal(saved);
  const current = () => history().at(-1) ?? start.state;
  const play = (action: string) => {
    const next = step(current(), action);
    setHistory((prev) => [...prev, next]);
  };
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <ThemeProvider
        fixedLayout={options.layout ?? { width: 390, height: 844 }}
      >
        <SokobanPlayerView
          definition={definition}
          state={current()}
          disabled={false}
          onReturnToLibrary={() => undefined}
          onAction={play}
          onUndo={
            history().length > 1
              ? () => setHistory((prev) => prev.slice(0, -1))
              : undefined
          }
        />
      </ThemeProvider>
    </ClockProvider>
  ));

  return {
    ...view,
    hint: () => sokobanPuzzlePacks.hint?.(definition, current()),
  };
}

test('shows deadlock warning with visual badge and one-tap Step back recovery', () => {
  const view = practice(CORNER_BOARD, { layout: { width: 900, height: 800 } });
  expect(screen.queryByTestId('sokoban-deadlock')).toBeNull();
  const boardChildrenBefore = Array.from(view.container.children);
  const board = view.getByTestId('sokoban-board');
  board.focus();
  fireEvent.keyDown(board, { key: 'ArrowLeft' });

  const alert = screen.getByTestId('sokoban-deadlock');
  expect(alert.dataset['kind']).toBe('corner');
  expect(alert.textContent).toContain('B2');
  expect(alert.closest('[data-component="ToastStack"]')).not.toBeNull();
  expect(view.queryByTestId('sokoban-deadlock')).toBeNull();
  expect(Array.from(view.container.children)).toEqual(boardChildrenBefore);
  expect(
    view.container.querySelector('[data-deadlocked="true"]')
  ).not.toBeNull();
  const stuckCell = () =>
    view.queryByRole('img', {
      name: 'B2: floor, stuck crate, column 2, row 2',
    });
  expect(stuckCell()).not.toBeNull();

  fireEvent.click(screen.getByTestId('sokoban-deadlock-explain'));
  expect(screen.getByTestId('sokoban-deadlock-recovery')).not.toBeNull();
  expect(view.queryByTestId('sokoban-deadlock')).toBeNull();
  expect(Array.from(view.container.children)).toEqual(boardChildrenBefore);

  fireEvent.click(screen.getByTestId('sokoban-deadlock-undo'));
  expect(screen.queryByTestId('sokoban-deadlock')).toBeNull();
  expect(Array.from(view.container.children)).toEqual(boardChildrenBefore);
  expect(view.container.querySelector('[data-deadlocked="true"]')).toBeNull();
  expect(stuckCell()).toBeNull();
  expect(view.getByRole('img', { name: 'C2: floor, crate' })).not.toBeNull();
});

test('the explanation tracks the frozen push through walks and undo, then clears for a legal solution', () => {
  const view = practice(
    JSON.stringify({
      format: 1,
      rows: ['########', '#  *  .#', '#   $  #', '#   @  #', '########'],
    })
  );
  const board = view.getByTestId('sokoban-board');
  board.focus();
  const move = (key: string) => fireEvent.keyDown(board, { key });
  const undo = () =>
    fireEvent.click(screen.getByTestId('sokoban-deadlock-undo'));
  expect(screen.queryByTestId('sokoban-deadlock-explain')).toBeNull();
  move('ArrowUp');
  const alert = screen.getByTestId('sokoban-deadlock');
  expect(alert.dataset['kind']).toBe('freeze');
  expect(alert.textContent).not.toContain('Leave room');
  move('ArrowLeft');
  fireEvent.click(screen.getByRole('button', { name: 'Why am I stuck?' }));
  expect(alert.textContent).toContain('Leave room');
  expect(alert.textContent).toContain('undo move 1, the push from E3 to E2');
  undo();
  expect(screen.getByTestId('sokoban-deadlock-recovery').textContent).toContain(
    'E3 to E2'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Hide explanation' }));
  expect(screen.queryByTestId('sokoban-deadlock-recovery')).toBeNull();
  undo();
  expect(screen.queryByTestId('sokoban-deadlock')).toBeNull();
  for (const direction of [
    'Left',
    'Up',
    'Right',
    'Right',
    'Down',
    'Right',
    'Up',
  ]) {
    move('Arrow' + direction);
    expect(screen.queryByTestId('sokoban-deadlock')).toBeNull();
  }
  expect(view.getByTestId('sokoban-counts').dataset['solved']).toBe('true');
});

test('a corner and a wall trap are explained separately without an invented undo', () => {
  practice(
    JSON.stringify({
      format: 1,
      rows: ['########', '#$  $  #', '#   @  #', '# .  . #', '########'],
    })
  );
  const alert = screen.getByTestId('sokoban-deadlock');
  expect(alert.textContent).toContain('Corner trap at B2.');
  expect(alert.textContent).toContain('No route to a goal from E2.');
  fireEvent.click(screen.getByTestId('sokoban-deadlock-explain'));
  expect(alert.textContent).toContain('Only push into a corner');
  expect(alert.textContent).toContain('Turn the crate earlier');
  expect(screen.queryByTestId('sokoban-deadlock-undo')).toBeNull();
  expect(screen.queryByTestId('sokoban-deadlock-recovery')).toBeNull();
});

test('only the two crates competing for the same goal are marked, and one Step back restores the solution', () => {
  const view = practice(
    JSON.stringify({ format: 1, rows: [' +$.~', ' $   ', '   $.'] })
  );
  const board = view.getByTestId('sokoban-board');
  board.focus();
  const move = (direction: string) =>
    fireEvent.keyDown(board, { key: 'Arrow' + direction });
  const marked = () =>
    view.container.querySelectorAll('[data-deadlocked="true"]');
  move('Down');
  expect(view.hint()).toBeNull();
  expect(marked()).toHaveLength(2);
  expect(
    view.container.querySelector('[data-piece="crate-0"] [data-deadlocked]')
  ).toBeNull();
  const alert = screen.getByTestId('sokoban-deadlock');
  expect(alert.textContent).toContain('B3, D3');
  expect(alert.textContent).toContain('at most one open goal');
  expect(alert.textContent).not.toContain('C1');
  fireEvent.click(screen.getByRole('button', { name: 'Why am I stuck?' }));
  expect(alert.textContent).toContain('save that goal');
  expect(alert.textContent).toContain('B2 to B3');
  fireEvent.click(screen.getByRole('button', { name: 'Step back' }));
  expect(view.hint()).toBe('r');
  expect(marked()).toHaveLength(0);
  expect(screen.queryByTestId('sokoban-deadlock')).toBeNull();
  for (const step of [
    'Right',
    'Down',
    'Down',
    'Left',
    'Up',
    'Down',
    'Right',
    'Right',
  ]) {
    move(step);
    expect(screen.queryByTestId('sokoban-deadlock')).toBeNull();
  }
  expect(view.getByTestId('sokoban-counts').dataset['solved']).toBe('true');
});

test('three crates competing for two goals are all named even after reassigning the first two', () => {
  const view = practice(
    JSON.stringify({ format: 1, rows: [' +$.    ', ' $      ', '.  $ $ .'] }),
    { savedMove: 'd' }
  );
  expect(screen.getByTestId('sokoban-deadlock').textContent).toContain(
    'Too few open goals within reach of B3, D3, F3.'
  );
  expect(
    view.container.querySelectorAll('[data-deadlocked="true"]')
  ).toHaveLength(3);
});

test('a crate that took the only reachable goal stays settled while the stranded crate is named', () => {
  const view = practice(
    JSON.stringify({ format: 1, rows: [' +$.~', ' $   ', ' . $ '] }),
    { savedMove: 'd' }
  );
  expect(screen.getByTestId('sokoban-deadlock').textContent).toContain(
    'Every goal within reach of D3 already has a crate.'
  );
  expect(
    view.container
      .querySelector('[data-piece="crate-1"]')
      ?.getAttribute('data-tone')
  ).toBe('settled');
  expect(
    view.container.querySelectorAll('[data-deadlocked="true"]')
  ).toHaveLength(1);
});

test('resuming a goal conflict gives general advice until a push is observed', () => {
  const view = practice(
    JSON.stringify({
      format: 1,
      rows: ['#########', '#  @   .#', '#  $    #', '#    $ .#', '#########'],
    }),
    { savedMove: 'd' }
  );
  expect(screen.getByTestId('sokoban-deadlock').dataset['kind']).toBe(
    'goal-conflict'
  );
  fireEvent.click(screen.getByTestId('sokoban-deadlock-explain'));
  expect(screen.getByTestId('sokoban-deadlock').textContent).toContain(
    'Each crate needs its own goal'
  );
  expect(screen.getByTestId('sokoban-deadlock-recovery').textContent).toContain(
    'try a different push'
  );
  fireEvent.click(screen.getByTestId('sokoban-deadlock-undo'));
  expect(screen.queryByTestId('sokoban-deadlock')).toBeNull();
  const board = view.getByTestId('sokoban-board');
  board.focus();
  fireEvent.keyDown(board, { key: 'ArrowDown' });
  expect(screen.queryByTestId('sokoban-deadlock-recovery')).toBeNull();
  fireEvent.click(screen.getByTestId('sokoban-deadlock-explain'));
  expect(screen.getByTestId('sokoban-deadlock-recovery').textContent).toContain(
    'D3 to D4'
  );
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

  setDefinition(
    JSON.stringify({ format: 1, rows: [' .$.~', ' @   ', ' $ $.'] })
  );
  await Promise.resolve();
  expect(unsolvable.textContent).toContain(
    'Too few open goals within reach of B3, D3'
  );
  expect(unsolvable.textContent).toContain('Move a crate or a goal');
  expect(unsolvable.textContent).not.toContain('C1');
  expect(unsolvable.textContent).not.toContain('add a goal');
});
