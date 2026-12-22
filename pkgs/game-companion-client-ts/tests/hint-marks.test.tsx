import { expect, spyOn, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { createStore, flush } from 'solid-js';
import { HintMarks } from '../src/guidance';

function square(name: string): HTMLElement {
  const cell = document.createElement('div');
  cell.dataset['companionCell'] = name;
  document.body.append(cell);
  return cell;
}

test('the marks follow squares that change in place, without a reactive warning', () => {
  const warned = spyOn(console, 'warn');
  const [first, second] = [square('e4'), square('d5')];
  const [hint, setHint] = createStore<{ cells: string[] }>({ cells: ['e4'] });
  const view = renderWithI18n(() => <HintMarks cells={hint.cells} />);
  flush();
  expect(first.hasAttribute('data-companion-hint')).toBe(true);
  setHint((next) => {
    next.cells[0] = 'd5';
  });
  flush();
  expect(first.hasAttribute('data-companion-hint')).toBe(false);
  expect(second.hasAttribute('data-companion-hint')).toBe(true);
  view.unmount();
  expect(second.hasAttribute('data-companion-hint')).toBe(false);
  expect(warned).not.toHaveBeenCalled();
  warned.mockRestore();
  for (const cell of [first, second]) cell.remove();
});
