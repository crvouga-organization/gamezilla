import { afterEach, expect, spyOn, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { waitFor } from '@solidjs/testing-library';
import { createStore, flush } from 'solid-js';
import { Guidance, HintMarks } from '../src/guidance';

const squares: HTMLElement[] = [];

afterEach(() => {
  for (const cell of squares.splice(0)) cell.remove();
});

function square(name: string): HTMLElement {
  const cell = document.createElement('div');
  cell.dataset['companionCell'] = name;
  document.body.append(cell);
  squares.push(cell);
  return cell;
}

function hinted(): (string | null)[] {
  return [...document.querySelectorAll('[data-hinted-cell]')].map((cell) =>
    cell.getAttribute('data-companion-cell')
  );
}

test('the marks follow squares that change in place, without a reactive warning', () => {
  const warned = spyOn(console, 'warn');
  square('e4');
  square('d5');
  const [hint, setHint] = createStore<{ cells: string[] }>({ cells: ['e4'] });
  const view = renderWithI18n(() => <HintMarks cells={hint.cells} />);
  flush();
  expect(hinted()).toEqual(['e4']);
  setHint((next) => {
    next.cells[0] = 'd5';
  });
  flush();
  expect(hinted()).toEqual(['d5']);
  view.unmount();
  expect(hinted()).toEqual([]);
  expect(warned).not.toHaveBeenCalled();
  warned.mockRestore();
});

test('the marks stay on the right squares when the board is redrawn or turned', async () => {
  const cell = square('e4');
  const view = renderWithI18n(() => <HintMarks cells={['e4']} />);
  flush();
  cell.dataset['companionCell'] = 'd5';
  const moved = square('e4');
  await waitFor(() => expect(hinted()).toEqual(['e4']));
  expect(moved.hasAttribute('data-hinted-cell')).toBe(true);
  delete moved.dataset['companionCell'];
  await waitFor(() => expect(hinted()).toEqual([]));
  view.unmount();
});

test('a hint about nothing marks nothing', () => {
  square('e4');
  const view = renderWithI18n(() => <HintMarks cells={[]} />);
  flush();
  expect(hinted()).toEqual([]);
  view.unmount();
});

test('only board squares are outlined, never the line that tells the goal', () => {
  square('e4');
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <ThemeProvider>
        <Guidance
          purpose="goal"
          message="Trap the king"
          boardProvidesGoal={false}
        />
        <HintMarks cells={['e4']} />
      </ThemeProvider>
    </ClockProvider>
  ));
  flush();
  expect(view.container.textContent).toContain('Trap the king');
  expect(hinted()).toEqual(['e4']);
  view.unmount();
});
