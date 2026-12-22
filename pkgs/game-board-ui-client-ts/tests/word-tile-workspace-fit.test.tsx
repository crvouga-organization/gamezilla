// @io-wall-ok timers
import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderWithI18n as render } from '@pkgs/bun-test-solid-client-ts/render';
import { cleanup } from '@solidjs/testing-library';
import { WordTileWorkspace } from '../src/word-tile-workbench/word-tile-workspace';

afterEach(cleanup);

function workbenchCss(): string {
  return readFileSync(
    join(
      import.meta.dirname,
      '../src/word-tile-workbench/word-tile-workbench.module.css'
    ),
    'utf8'
  );
}

async function settledPaint(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
}

test('puzzle session container fills fixed board workspace width and height', () => {
  const css = workbenchCss();
  expect(css).toMatch(
    /:global\(\[data-game-fixed\]\)\s+:not\(\[data-game-board-content\]\):has\(> \.layout\[data-task="puzzle"\]\)\s*\{\s*max-width:\s*none;\s*padding:\s*0;\s*\}/
  );
  expect(css).toMatch(
    /:global\(\[data-game-fixed\] \[data-board-workspace\]\)\s+:not\(\[data-game-board-content\]\):has\(> \.layout\[data-task="puzzle"\]\)\s*\{\s*flex:\s*1 1 0;\s*min-height:\s*0;\s*\}/
  );
  expect(css).toMatch(
    /\.layout\[data-fill="true"\] \.board > \*\s*\{[\s\S]*padding-inline:\s*0;[\s\S]*\}/
  );
});

test('WordTileWorkspace measures remaining fixed stage height across puzzle wrappers instead of locking to its own height', async () => {
  const view = render(() => (
    <div data-game-fixed="true">
      <div data-board-workspace="true">
        <div data-game-board="" data-testid="board-region">
          <div data-game-board-content="" data-testid="board-content">
            <div style={{ display: 'contents' }}>
              <div data-testid="daily-nav">Daily word puzzle</div>
              <div
                data-testid="puzzle-session"
                style={{
                  display: 'flex',
                  'flex-direction': 'column',
                  'row-gap': '4px',
                }}
              >
                <div data-testid="play-details">Rack 1 of 3</div>
                <WordTileWorkspace
                  task="puzzle"
                  board={<div data-testid="board-slot" />}
                  rack={<div data-testid="rack-slot" />}
                  actions={<div data-testid="actions-slot" />}
                  feedback={<div data-testid="feedback-slot" />}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  ));

  const region = view.getByTestId('board-region');
  const content = view.getByTestId('board-content');
  const dailyNav = view.getByTestId('daily-nav');
  const playDetails = view.getByTestId('play-details');
  const workspace = view.container.querySelector<HTMLElement>(
    '[data-word-tile-workspace]'
  );
  if (!workspace) throw new Error('Missing WordTileWorkspace');

  Object.defineProperty(region, 'clientHeight', { value: 1083 });
  Object.defineProperty(content, 'offsetHeight', { value: 1083 });
  Object.defineProperty(dailyNav, 'offsetHeight', { value: 44 });
  Object.defineProperty(playDetails, 'offsetHeight', { value: 76 });
  Object.defineProperty(workspace, 'offsetHeight', { value: 340 });
  workspace.getBoundingClientRect = () => new DOMRect(0, 0, 776, 340);

  await settledPaint();

  expect(workspace.dataset['fill']).toBe('true');
  expect(workspace.dataset['layout']).toBe('wide');
  expect(workspace.style.getPropertyValue('--word-tile-room')).toBe('959px');
});

test('WordTileWorkspace directly inside a fixed match stage receives the full board height', async () => {
  const view = render(() => (
    <div data-game-fixed="true">
      <div data-board-workspace="true">
        <div data-game-board="" data-testid="board-region">
          <div data-game-board-content="" data-testid="board-content">
            <WordTileWorkspace
              task="match"
              board={<div data-testid="board-slot" />}
              rack={<div data-testid="rack-slot" />}
              actions={<div data-testid="actions-slot" />}
              feedback={<div data-testid="feedback-slot" />}
            />
          </div>
        </div>
      </div>
    </div>
  ));

  const region = view.getByTestId('board-region');
  const content = view.getByTestId('board-content');
  const workspace = view.container.querySelector<HTMLElement>(
    '[data-word-tile-workspace]'
  );
  if (!workspace) throw new Error('Missing WordTileWorkspace');

  Object.defineProperty(region, 'clientHeight', { value: 1083 });
  Object.defineProperty(content, 'offsetHeight', { value: 1083 });
  Object.defineProperty(workspace, 'offsetHeight', { value: 480 });
  let rectReads = 0;
  workspace.getBoundingClientRect = () => {
    rectReads += 1;
    return new DOMRect(0, 0, 776, 480);
  };

  await settledPaint();

  expect(workspace.dataset['fill']).toBe('true');
  expect(workspace.dataset['layout']).toBe('wide');
  expect(workspace.style.getPropertyValue('--word-tile-room')).toBe('1083px');
  expect(rectReads).toBe(1);
});

test('short landscape matches reserve seven touch targets beside the rack', () => {
  const landscape = workbenchCss().split(
    '@media (37rem <= width <= 639px) and (21rem <= height < 440px)'
  )[1];
  expect(landscape).toContain(
    '--board-span: calc(7 * var(--ui-control-size-md))'
  );
  expect(landscape).toContain(
    'grid-template-columns: var(--board-span) minmax(0, 1fr)'
  );
  expect(landscape).toContain('height: calc(100dvh - var(--ui-space-5))');
});

function resizeEntry(
  target: Element,
  width: number,
  height: number
): ResizeObserverEntry {
  const rect = new DOMRect(0, 0, width, height);
  const size: ResizeObserverSize = { blockSize: height, inlineSize: width };
  return {
    target,
    contentRect: rect,
    borderBoxSize: [size],
    contentBoxSize: [size],
    devicePixelContentBoxSize: [size],
  };
}

function renderFixedMatchWorkspace() {
  const view = render(() => (
    <div data-game-fixed="true">
      <div data-board-workspace="true">
        <div data-game-board="" data-testid="board-region">
          <div data-game-board-content="" data-testid="board-content">
            <WordTileWorkspace
              task="match"
              board={<div data-testid="board-slot" />}
              rack={<div data-testid="rack-slot" />}
              actions={<div data-testid="actions-slot" />}
              feedback={<div data-testid="feedback-slot" />}
            />
          </div>
        </div>
      </div>
    </div>
  ));
  const region = view.getByTestId('board-region');
  const workspace = view.container.querySelector<HTMLElement>(
    '[data-word-tile-workspace]'
  );
  if (!workspace) throw new Error('Missing WordTileWorkspace');
  return { region, workspace };
}

test('WordTileWorkspace skips self-only height-echo resize observer callbacks when width is unchanged', async () => {
  const original = globalThis.ResizeObserver;
  let deliver: ResizeObserverCallback | undefined;
  globalThis.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) {
      deliver = callback;
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  try {
    const probe = new ResizeObserver(() => {});
    const { region, workspace } = renderFixedMatchWorkspace();
    if (!deliver) throw new Error('Missing ResizeObserver callback');
    let regionHeight = 1000;
    let workspaceWidth = 776;
    let rectReads = 0;
    Object.defineProperty(region, 'clientHeight', {
      configurable: true,
      get: () => regionHeight,
    });
    workspace.getBoundingClientRect = () => {
      rectReads += 1;
      return new DOMRect(0, 0, workspaceWidth, regionHeight);
    };

    await settledPaint();
    rectReads = 0;

    regionHeight = 900;
    deliver(
      [resizeEntry(region, 776, 900), resizeEntry(workspace, 776, 900)],
      probe
    );
    await settledPaint();
    expect(rectReads).toBe(1);
    expect(workspace.style.getPropertyValue('--word-tile-room')).toBe('900px');

    deliver([resizeEntry(workspace, 776, 880)], probe);
    await settledPaint();
    expect(rectReads).toBe(1);

    workspaceWidth = 500;
    deliver([resizeEntry(workspace, 500, 880)], probe);
    await settledPaint();
    expect(rectReads).toBe(2);
    expect(workspace.dataset['layout']).toBe('stacked');
  } finally {
    globalThis.ResizeObserver = original;
  }
});
