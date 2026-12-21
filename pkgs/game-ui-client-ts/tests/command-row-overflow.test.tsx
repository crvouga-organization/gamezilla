// @io-wall-ok timers
import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import {
  fitCommands,
  GameCommandBar,
} from '@pkgs/game-ui-client-ts/game-action-bar';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';

const rowCss = readFileSync(
  join(import.meta.dir, '../src/game-session-layout/command-bar.module.css'),
  'utf8'
);

afterEach(cleanup);

function phoneRow(width: number): void {
  const row = document.querySelector<HTMLElement>('[data-command-part="row"]');
  if (row === null) throw new Error('Expected a command row');
  row.style.flexWrap = 'nowrap';
  row.style.columnGap = '4px';
  Object.defineProperty(row, 'clientWidth', {
    configurable: true,
    value: width,
  });
  for (const command of row.querySelectorAll('.btn'))
    Object.defineProperty(command, 'offsetWidth', {
      configurable: true,
      value: 70,
    });
  row.append('');
}

function commandRow(pressed: string[] = []) {
  const press = (id: string) => () => {
    pressed.push(id);
  };
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <GameCommandBar>
        <Button title="Resign" intent="danger" onClick={press('resign')} />
        <Button title="Hint" onClick={press('hint')} />
        <Button title="Undo" onClick={press('undo')} />
        <Button title="Rotate" onClick={press('rotate')} />
        <Button title="Moves" onClick={press('moves')} />
        <Button
          title="Next"
          onClick={press('next')}
          dataSet={{ 'bar-rank': '0' }}
        />
      </GameCommandBar>
    </ThemeProvider>
  ));
}

const behindMore = () =>
  [...document.querySelectorAll('[data-bar-overflow="true"]')].map((command) =>
    command.textContent.trim()
  );

describe('fitCommands', () => {
  const ranks: Readonly<Record<string, number>> = {
    a: 0,
    b: 1,
    c: 1,
    d: 2,
  };
  const rank = (id: string): number => ranks[id] ?? 9;

  test('everything that fits is drawn and nothing goes behind More', () => {
    expect(fitCommands(['a', 'b', 'c', 'd'], 4, rank)).toEqual({
      direct: ['a', 'b', 'c', 'd'],
      more: [],
    });
  });

  test('More takes a place, equal ranks leave together, and order is kept', () => {
    expect(fitCommands(['d', 'b', 'a', 'c'], 3, rank)).toEqual({
      direct: ['a'],
      more: ['d', 'b', 'c'],
    });
  });
});

// regression: game-command-row-scrolls-sideways
test('a phone row that cannot hold every command puts the rest behind More, the destructive one first', async () => {
  commandRow();
  phoneRow(300);
  const more = await screen.findByTestId('game-command-more');
  expect(behindMore()).toEqual(['Resign', 'Rotate', 'Moves']);
  expect(more.getAttribute('aria-expanded')).toBe('false');
  expect(rowCss).not.toMatch(/overflow(-x)?:\s*(auto|scroll)/);
});

test('More lifts the other commands, a press on one runs it and puts them away', async () => {
  const pressed: string[] = [];
  commandRow(pressed);
  phoneRow(300);
  const more = await screen.findByTestId('game-command-more');
  const row = more.closest('[data-command-part="row"]');
  fireEvent.click(more);
  flush();
  expect(more.getAttribute('aria-expanded')).toBe('true');
  expect(row?.getAttribute('data-expanded')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Resign' }));
  flush();
  expect(pressed).toEqual(['resign']);
  expect(more.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(more);
  flush();
  fireEvent.keyDown(more, { key: 'Escape' });
  flush();
  expect(more.getAttribute('aria-expanded')).toBe('false');
});

test('a row with room for every command has no More button', async () => {
  commandRow();
  phoneRow(300);
  await screen.findByTestId('game-command-more');
  phoneRow(800);
  await waitFor(() =>
    expect(screen.queryByTestId('game-command-more')).toBeNull()
  );
  expect(behindMore()).toEqual([]);
});

test('keyboard users can enter the expanded commands and Escape returns to More', async () => {
  commandRow();
  phoneRow(300);
  const more = await screen.findByTestId('game-command-more');
  more.focus();
  fireEvent.click(more);
  flush();
  const first = document.querySelector('[data-bar-overflow="true"]');
  expect(document.activeElement).toBe(first);
  if (!first) throw new Error('Expected overflow commands');
  fireEvent.keyDown(first, { key: 'Escape' });
  flush();
  expect(document.activeElement).toBe(more);
  expect(more.getAttribute('aria-expanded')).toBe('false');
});

test('a very narrow row never promotes the first destructive command over the primary action', async () => {
  commandRow();
  phoneRow(100);
  await screen.findByTestId('game-command-more');
  expect(behindMore()).toContain('Resign');
  expect(behindMore()).toHaveLength(6);
});

test('with room for one command and More, the highest priority command stays visible', async () => {
  commandRow();
  phoneRow(140);
  await screen.findByTestId('game-command-more');
  expect(behindMore()).toEqual(['Resign', 'Hint', 'Undo', 'Rotate', 'Moves']);
});

test('resizing the command row reuses cached button widths without toggling data-measuring', async () => {
  const callbacks: (() => void)[] = [];
  const OriginalResizeObserver = window.ResizeObserver;
  class StubResizeObserver implements ResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      callbacks.push(() => callback([], this));
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  window.ResizeObserver = StubResizeObserver;
  try {
    commandRow();
    phoneRow(300);
    await screen.findByTestId('game-command-more');
    const row = document.querySelector<HTMLElement>(
      '[data-command-part="row"]'
    );
    if (row === null) throw new Error('Expected a command row');
    let measureToggles = 0;
    const origSetAttr = row.setAttribute.bind(row);
    row.setAttribute = (name, value) => {
      if (name === 'data-measuring') measureToggles++;
      origSetAttr(name, value);
    };
    Object.defineProperty(row, 'clientWidth', {
      configurable: true,
      value: 230,
    });
    for (const fire of callbacks) fire();
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
    expect(measureToggles).toBe(0);
    expect(behindMore()).toEqual(['Resign', 'Undo', 'Rotate', 'Moves']);
  } finally {
    window.ResizeObserver = OriginalResizeObserver;
  }
});
