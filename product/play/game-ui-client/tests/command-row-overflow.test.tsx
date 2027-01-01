// @io-wall-ok timers
import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Button } from '@platform/ui-client/button';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import {
  fitCommands,
  GameCommandBar,
} from '@product/game-ui-client/game-action-bar';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, For, flush } from 'solid-js';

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

test('the measured command row uses the design system bottom actions', () => {
  commandRow();
  const row = document.querySelector('[data-command-part="row"]');
  expect(row?.getAttribute('data-component')).toBe('BottomActionRow');
});

test('every command keeps at least the width its words were measured at', async () => {
  commandRow();
  phoneRow(300);
  await screen.findByTestId('game-command-more');
  const kept = [...document.querySelectorAll<HTMLElement>('.btn')]
    .filter((command) => command.dataset['testid'] !== 'game-command-more')
    .map((command) => command.style.getPropertyValue('--command-words'));
  expect(kept).toEqual(Array.from({ length: 6 }, () => '70px'));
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

test('choosing a focused overflow command returns to More unless the action moved focus', async () => {
  const pressed: string[] = [];
  commandRow(pressed);
  phoneRow(300);
  const more = await screen.findByTestId('game-command-more');
  const rotate = screen.getByRole('button', { name: 'Rotate' });
  const undo = screen.getByRole('button', { name: 'Undo' });
  for (const follow of [false, true]) {
    more.focus();
    fireEvent.click(more);
    flush();
    rotate.focus();
    if (follow)
      rotate.addEventListener('click', () => undo.focus(), { once: true });
    fireEvent.click(rotate);
    flush();
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(follow ? undo : more);
  }
  expect(pressed).toEqual(['rotate', 'rotate']);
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

function dialogRow() {
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <GameCommandBar>
        <Button title="Practice line" />
        <Button title="Play from here" aria-haspopup="dialog" />
        <Button title="Edit position" aria-haspopup="dialog" />
        <Button title="My lines" aria-haspopup="dialog" />
      </GameCommandBar>
    </ThemeProvider>
  ));
}

// regression: dialog-commands-all-behind-more
test('commands that open a dialog go behind More one at a time, the last one first', async () => {
  dialogRow();
  phoneRow(290);
  await screen.findByTestId('game-command-more');
  expect(behindMore()).toEqual(['My lines']);
  phoneRow(220);
  await waitFor(() =>
    expect(behindMore()).toEqual(['Edit position', 'My lines'])
  );
});

test('coalesces burst mutations into one frame measurement and skips self-mutations for More', async () => {
  const frames: FrameRequestCallback[] = [];
  const originalRaf = window.requestAnimationFrame;
  const originalCancel = window.cancelAnimationFrame;
  window.requestAnimationFrame = (cb) => {
    frames.push(cb);
    return frames.length;
  };
  window.cancelAnimationFrame = () => undefined;
  let reads = 0;
  try {
    commandRow();
    const row = document.querySelector<HTMLElement>(
      '[data-command-part="row"]'
    );
    if (row === null) throw new Error('Expected a command row');
    row.style.flexWrap = 'nowrap';
    row.style.columnGap = '4px';
    Object.defineProperty(row, 'clientWidth', {
      configurable: true,
      value: 300,
    });
    for (const command of row.querySelectorAll('.btn')) {
      Object.defineProperty(command, 'offsetWidth', {
        configurable: true,
        get() {
          reads += 1;
          return 70;
        },
      });
    }
    row.append('');
    row.append('');
    row.append('');
    await Promise.resolve();
    expect(reads).toBe(0);
    for (const cb of frames.splice(0)) cb(16);
    flush();
    expect(screen.queryByTestId('game-command-more')).not.toBeNull();
    expect(reads).toBe(6);
    await Promise.resolve();
    expect(frames).toHaveLength(0);
    expect(reads).toBe(6);
  } finally {
    window.requestAnimationFrame = originalRaf;
    window.cancelAnimationFrame = originalCancel;
  }
});

function createManualResizeEnv() {
  const frames: FrameRequestCallback[] = [];
  const originalRaf = window.requestAnimationFrame;
  const originalCancel = window.cancelAnimationFrame;
  const originalResizeObserver = globalThis.ResizeObserver;
  let triggerResize: (() => void) | undefined;
  class ManualResizeObserver implements ResizeObserver {
    readonly #callback: ResizeObserverCallback;
    readonly #targets = new Set<Element>();
    constructor(callback: ResizeObserverCallback) {
      this.#callback = callback;
      triggerResize = () => {
        this.#callback(
          [...this.#targets].map(
            (target): ResizeObserverEntry => ({
              target,
              contentRect: new DOMRect(0, 0, 0, 0),
              borderBoxSize: [],
              contentBoxSize: [],
              devicePixelContentBoxSize: [],
            })
          ),
          this
        );
      };
    }
    observe(target: Element): void {
      this.#targets.add(target);
    }
    unobserve(target: Element): void {
      this.#targets.delete(target);
    }
    disconnect(): void {
      this.#targets.clear();
    }
  }
  window.requestAnimationFrame = (cb) => {
    frames.push(cb);
    return frames.length;
  };
  window.cancelAnimationFrame = () => undefined;
  globalThis.ResizeObserver = ManualResizeObserver;
  return {
    flushFrames: (time: number) => {
      for (const cb of frames.splice(0)) cb(time);
      flush();
    },
    resize: () => triggerResize?.(),
    restore: () => {
      window.requestAnimationFrame = originalRaf;
      window.cancelAnimationFrame = originalCancel;
      globalThis.ResizeObserver = originalResizeObserver;
    },
  };
}

test('reuses cached natural command widths across resize observer updates without toggling data-measuring', () => {
  const env = createManualResizeEnv();
  let reads = 0;
  let width = 300;
  try {
    commandRow();
    const row = document.querySelector<HTMLElement>(
      '[data-command-part="row"]'
    );
    if (row === null) throw new Error('Expected a command row');
    row.style.flexWrap = 'nowrap';
    row.style.columnGap = '4px';
    Object.defineProperty(row, 'clientWidth', {
      configurable: true,
      get: () => width,
    });
    for (const command of row.querySelectorAll('.btn')) {
      Object.defineProperty(command, 'offsetWidth', {
        configurable: true,
        get() {
          reads += 1;
          return 70;
        },
      });
    }
    env.flushFrames(16);
    expect(reads).toBe(6);
    expect(behindMore()).toEqual(['Resign', 'Rotate', 'Moves']);

    width = 220;
    env.resize();
    env.flushFrames(32);
    expect(reads).toBe(6);
    expect(behindMore()).toEqual(['Resign', 'Undo', 'Rotate', 'Moves']);

    width = 600;
    env.resize();
    env.flushFrames(48);
    expect(reads).toBe(6);
    expect(behindMore()).toEqual([]);
  } finally {
    env.restore();
  }
});

test('caches natural widths across multiple layout keys without re-measuring when toggling back and forth', () => {
  const env = createManualResizeEnv();
  let reads = 0;
  let width = 300;
  try {
    commandRow();
    const row = document.querySelector<HTMLElement>(
      '[data-command-part="row"]'
    );
    if (row === null) throw new Error('Expected a command row');
    row.style.flexWrap = 'nowrap';
    row.style.columnGap = '4px';
    Object.defineProperty(row, 'clientWidth', {
      configurable: true,
      get: () => width,
    });
    for (const command of row.querySelectorAll('.btn')) {
      Object.defineProperty(command, 'offsetWidth', {
        configurable: true,
        get() {
          reads += 1;
          return 70;
        },
      });
    }
    env.flushFrames(16);
    expect(reads).toBe(6);

    row.style.columnGap = '0px';
    width = 240;
    env.resize();
    env.flushFrames(32);
    expect(reads).toBe(12);

    row.style.columnGap = '4px';
    width = 300;
    env.resize();
    env.flushFrames(48);
    expect(reads).toBe(12);

    row.style.columnGap = '0px';
    width = 220;
    env.resize();
    env.flushFrames(64);
    expect(reads).toBe(12);
  } finally {
    env.restore();
  }
});

function countWidthReads(row: HTMLElement, onRead: () => void): void {
  for (const command of row.querySelectorAll('.btn')) {
    Object.defineProperty(command, 'offsetWidth', {
      configurable: true,
      get() {
        onRead();
        return 70;
      },
    });
  }
}

function redrawnCommandRow() {
  const [drawn, setDrawn] = createSignal([{ hint: 'Hint' }]);
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <GameCommandBar>
        <For each={drawn()}>
          {(row) => (
            <>
              <Button title={row.hint} />
              <Button title="Undo" />
              <Button title="Resign" intent="danger" />
            </>
          )}
        </For>
      </GameCommandBar>
    </ThemeProvider>
  ));
  const row = document.querySelector<HTMLElement>('[data-command-part="row"]');
  if (row === null) throw new Error('Expected a command row');
  row.style.flexWrap = 'nowrap';
  row.style.columnGap = '4px';
  Object.defineProperty(row, 'clientWidth', { configurable: true, value: 150 });
  return {
    row,
    redraw: (hint: string): void => {
      setDrawn([{ hint }]);
      flush();
    },
  };
}

test('More refits when icons move beside the labels at the same row width', () => {
  const env = createManualResizeEnv();
  try {
    const { row } = redrawnCommandRow();
    row.style.setProperty('--action-direction', 'column');
    let buttonWidth = 44;
    for (const command of row.querySelectorAll('.btn')) {
      Object.defineProperty(command, 'offsetWidth', {
        configurable: true,
        get: () => buttonWidth,
      });
    }
    env.flushFrames(16);
    expect(behindMore()).toEqual([]);

    row.style.setProperty('--action-direction', 'row');
    buttonWidth = 70;
    env.resize();
    env.flushFrames(32);
    expect(behindMore()).toEqual(['Undo', 'Resign']);

    row.style.setProperty('--action-direction', 'column');
    buttonWidth = 44;
    env.resize();
    env.flushFrames(48);
    expect(behindMore()).toEqual([]);
  } finally {
    env.restore();
  }
});

// regression: turning-the-phone-remeasures-the-command-row
test('a turn of the phone that draws the same commands anew measures nothing again', () => {
  const env = createManualResizeEnv();
  let reads = 0;
  const count = (): void => {
    reads += 1;
  };
  try {
    const { row, redraw } = redrawnCommandRow();
    countWidthReads(row, count);
    env.flushFrames(16);
    expect(reads).toBe(3);
    expect(behindMore()).toEqual(['Undo', 'Resign']);

    const before = row.querySelector('.btn');
    redraw('Hint');
    countWidthReads(row, count);
    env.resize();
    env.flushFrames(32);
    expect(row.querySelector('.btn')).not.toBe(before);
    expect(reads).toBe(3);
    expect(behindMore()).toEqual(['Undo', 'Resign']);

    redraw('Show a hint');
    countWidthReads(row, count);
    env.resize();
    env.flushFrames(48);
    expect(reads).toBe(6);
  } finally {
    env.restore();
  }
});
