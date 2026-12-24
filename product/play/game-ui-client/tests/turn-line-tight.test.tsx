// @io-wall-ok timers
import { afterEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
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

class ControlledResizeObserver implements ResizeObserver {
  static latest: ControlledResizeObserver | undefined;
  readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    ControlledResizeObserver.latest = this;
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  emit(target: Element, width: number, height: number): void {
    const size: ResizeObserverSize = { inlineSize: width, blockSize: height };
    const entry: ResizeObserverEntry = {
      target,
      borderBoxSize: [size],
      contentBoxSize: [size],
      devicePixelContentBoxSize: [size],
      contentRect: new DOMRectReadOnly(0, 0, width, height),
    };
    this.callback([entry], this);
  }
}

function installControlledObservers(): {
  readonly flushFrames: () => void;
  readonly restore: () => void;
} {
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalRaf = window.requestAnimationFrame;
  const rafQueue: FrameRequestCallback[] = [];
  ControlledResizeObserver.latest = undefined;
  window.requestAnimationFrame = (cb) => {
    rafQueue.push(cb);
    return rafQueue.length;
  };
  globalThis.ResizeObserver = ControlledResizeObserver;
  return {
    flushFrames: () => {
      for (const cb of rafQueue.splice(0)) cb(16);
    },
    restore: () => {
      globalThis.ResizeObserver = originalResizeObserver;
      window.requestAnimationFrame = originalRaf;
    },
  };
}

function setLineMetrics(
  element: HTMLElement,
  metrics: {
    readonly width: number;
    readonly height: number;
    readonly scrollHeight: number;
  }
): void {
  Object.defineProperty(element, 'clientWidth', {
    configurable: true,
    value: metrics.width,
  });
  Object.defineProperty(element, 'clientHeight', {
    configurable: true,
    value: metrics.height,
  });
  Object.defineProperty(element, 'scrollHeight', {
    configurable: true,
    value: metrics.scrollHeight,
  });
}

test('a status line whose words need more lines than its clamp is marked tight', () => {
  const long = line(55, 44);
  const short = line(36, 44);
  let removals = 0;
  const origRemove = short.removeAttribute.bind(short);
  short.removeAttribute = (name: string) => {
    if (name === 'data-tight') removals += 1;
    origRemove(name);
  };
  markTight(long);
  markTight(short);
  expect(long.hasAttribute('data-tight')).toBe(true);
  expect(short.hasAttribute('data-tight')).toBe(false);
  expect(removals).toBe(0);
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

test('a tight thinking line is marked before first paint and kept mounted across unrelated note updates', async () => {
  const env = installControlledObservers();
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
    setLineMetrics(titleLine, { width: 175, height: 32, scrollHeight: 55 });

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
    env.restore();
  }
});

function requireTitleLine(container: HTMLElement): HTMLElement {
  const line = container.querySelector<HTMLElement>(
    '[data-turn-pill-line="title"]'
  );
  if (!line) throw new Error('Missing turn pill title line');
  return line;
}

test('a post-paint ResizeObserver tight flip replaces the title line element itself with data-tight already set so the line box never shifts', async () => {
  const env = installControlledObservers();
  try {
    const view = render(() => (
      <GameTurnPill
        live
        emphasis="thinking"
        wording="You're watching. Bot (medium) to move."
        title={<span>{"You're watching. Bot (medium) to move."}</span>}
      />
    ));
    const words = view.container.querySelector<HTMLElement>(
      '[data-turn-pill-words]'
    );
    const titleLine = requireTitleLine(view.container);
    setLineMetrics(titleLine, { width: 0, height: 44, scrollHeight: 55 });

    await Promise.resolve();
    expect(titleLine.hasAttribute('data-tight')).toBe(false);
    const initialSpan = titleLine.firstElementChild;
    const initialThinking = titleLine.querySelector(
      '[data-component="GameTurnThinking"]'
    );

    ControlledResizeObserver.latest?.emit(titleLine, 175, 44);
    const tightLine = requireTitleLine(view.container);
    expect(tightLine).not.toBe(titleLine);
    expect(titleLine.hasAttribute('data-tight')).toBe(false);
    expect(tightLine.hasAttribute('data-tight')).toBe(true);
    expect(view.container.querySelector('[data-turn-pill-words]')).toBe(words);
    const tightSpan = tightLine.firstElementChild;
    expect(tightSpan).not.toBe(initialSpan);
    expect(
      tightLine.querySelector('[data-component="GameTurnThinking"]')
    ).not.toBe(initialThinking);

    ControlledResizeObserver.latest?.emit(tightLine, 175, 44);
    expect(requireTitleLine(view.container)).toBe(tightLine);

    setLineMetrics(tightLine, { width: 360, height: 44, scrollHeight: 32 });
    ControlledResizeObserver.latest?.emit(tightLine, 360, 44);
    const wideLine = requireTitleLine(view.container);
    expect(wideLine).not.toBe(tightLine);
    expect(wideLine.hasAttribute('data-tight')).toBe(false);
    expect(wideLine.firstElementChild).not.toBe(tightSpan);

    setLineMetrics(wideLine, { width: 175, height: 30, scrollHeight: 55 });
    ControlledResizeObserver.latest?.emit(wideLine, 175, 30);
    const reTightLine = requireTitleLine(view.container);
    expect(reTightLine).not.toBe(wideLine);
    expect(reTightLine.hasAttribute('data-tight')).toBe(true);
    expect(reTightLine.firstElementChild).not.toBe(wideLine.firstElementChild);
  } finally {
    env.restore();
  }
});
