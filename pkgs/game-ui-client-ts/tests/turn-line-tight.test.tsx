import { afterEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import { renderWithI18n as render } from '@pkgs/bun-test-solid-client-ts/render';
import { settleBeforePaint } from '@pkgs/ui-root-client-ts/observe-element-resize';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { GameTurnPill, markTight } from '../src/game-turn-pill';

afterEach(cleanup);

const stage = await Bun.file(
  join(
    import.meta.dir,
    '..',
    'src',
    'game-session-layout',
    'game-session-layout.module.css'
  )
).text();

function line(content: number, box: number) {
  const node = document.createElement('div');
  Object.defineProperty(node, 'scrollHeight', { value: content });
  Object.defineProperty(node, 'clientHeight', { value: box });
  return node;
}

test('a status line whose words need more lines than its clamp is marked tight', () => {
  const long = line(55, 44);
  const short = line(36, 44);
  markTight(long);
  markTight(short);
  expect(long.hasAttribute('data-tight')).toBe(true);
  expect(short.hasAttribute('data-tight')).toBe(false);
});

test('the short phone band sets a tight line smaller on a third line instead of cutting its end', () => {
  const rule = stage
    .split('}')
    .find((body) =>
      body.includes(
        '[data-turn-pill-words] > [data-turn-pill-line][data-tight]'
      )
    );
  expect(rule).toContain('-webkit-line-clamp: 3');
  expect(rule).toContain('font-size: var(--ui-font-size-xs)');
});

class SilentResizeObserver implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

test('a tight thinking line is marked before first paint and kept mounted across unrelated note updates', async () => {
  const originalResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = SilentResizeObserver;
  try {
    const [note, setNote] = createSignal('1');
    const view = render(() => (
      <GameTurnPill
        emphasis="thinking"
        wording="RainbowChameleon163 to move."
        title={<span>RainbowChameleon163 to move.</span>}
        note={<span>{note()}</span>}
      />
    ));
    const titleLine = view.container.querySelector<HTMLElement>(
      '[data-turn-pill-line="title"]'
    );
    const thinking = view.container.querySelector<HTMLElement>(
      '[data-component="GameTurnThinking"]'
    );
    if (!titleLine || !thinking) throw new Error('Missing turn pill line');
    Object.defineProperty(titleLine, 'clientWidth', {
      configurable: true,
      value: 175,
    });
    Object.defineProperty(titleLine, 'clientHeight', {
      configurable: true,
      value: 32,
    });
    Object.defineProperty(titleLine, 'scrollHeight', {
      configurable: true,
      value: 55,
    });

    await Promise.resolve();
    expect(titleLine.hasAttribute('data-tight')).toBe(true);

    setNote('2');
    flush();
    await Promise.resolve();
    expect(view.container.querySelector('[data-turn-pill-line="title"]')).toBe(
      titleLine
    );
    expect(
      view.container.querySelector('[data-component="GameTurnThinking"]')
    ).toBe(thinking);
  } finally {
    globalThis.ResizeObserver = originalResizeObserver;
  }
});

test('GameTurnPill defers data-tight writes until flush so sibling settleBeforePaint readers read before DOM mutation', async () => {
  const originalResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = SilentResizeObserver;
  let stopSibling: (() => void) | undefined;
  try {
    const view = render(() => (
      <GameTurnPill
        emphasis="thinking"
        wording="RainbowChameleon163 to move."
        title={<span>RainbowChameleon163 to move.</span>}
      />
    ));
    const titleLine = view.container.querySelector<HTMLElement>(
      '[data-turn-pill-line="title"]'
    );
    if (!titleLine) throw new Error('Missing turn pill line');
    Object.defineProperty(titleLine, 'clientWidth', {
      configurable: true,
      value: 175,
    });
    Object.defineProperty(titleLine, 'clientHeight', {
      configurable: true,
      value: 32,
    });
    Object.defineProperty(titleLine, 'scrollHeight', {
      configurable: true,
      value: 55,
    });
    let tightDuringSiblingRead: boolean | undefined;
    stopSibling = settleBeforePaint(
      window,
      () => {
        tightDuringSiblingRead = titleLine.hasAttribute('data-tight');
        return 100;
      },
      { passes: 1 }
    );

    await Promise.resolve();
    expect(tightDuringSiblingRead).toBe(false);
    expect(titleLine.hasAttribute('data-tight')).toBe(true);
  } finally {
    stopSibling?.();
    globalThis.ResizeObserver = originalResizeObserver;
  }
});
