// @io-wall-ok timers
import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { cleanup } from '@solidjs/testing-library';
import { WordTileBoard } from '../src/word-tile-board/index';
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
              <div data-testid="daily-nav">Daily Puzzles</div>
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
  expect(landscape).toContain(
    '.layout[data-task="match"][data-has-rack="true"]:first-child'
  );
});

test('a short finished match presents the final board before its scoring breakdown', async () => {
  const resize = stubManualResizeObserver();
  try {
    const { region, workspace } = renderFixedMatchWorkspace(true);
    let height = 313;
    Object.defineProperty(region, 'clientHeight', { get: () => height });
    await settledPaint();
    expect(workspace.dataset['scoreBelow']).toBe('true');
    expect(workspace.firstElementChild?.textContent).toBe('Inspect board');
    height = 600;
    resize.notify([resizeEntry(region, 390, height)]);
    await settledPaint();
    expect(workspace.dataset['scoreBelow']).toBeUndefined();
    expect(workspace.firstElementChild?.textContent).toBe('Final scoring');
  } finally {
    resize.restore();
  }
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

function renderFixedMatchWorkspace(finished = false) {
  const view = render(() => (
    <div data-game-fixed="true">
      <div data-board-workspace="true">
        <div data-game-board="" data-testid="board-region">
          <div data-game-board-content="" data-testid="board-content">
            <WordTileWorkspace
              task="match"
              finished={finished}
              notice={finished && <div>Final scoring</div>}
              board={<div data-testid="board-slot">Inspect board</div>}
              rack={!finished && <div data-testid="rack-slot" />}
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

function stubManualResizeObserver(): {
  readonly notify: (entries?: ResizeObserverEntry[]) => void;
  readonly restore: () => void;
} {
  const original = globalThis.ResizeObserver;
  let deliver: ((entries: ResizeObserverEntry[]) => void) | undefined;
  class ManualResizeObserver implements ResizeObserver {
    private readonly callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }
    observe(): void {
      deliver = (entries) => {
        this.callback(entries, this);
      };
    }
    unobserve(): void {}
    disconnect(): void {}
  }
  globalThis.ResizeObserver = ManualResizeObserver;
  return {
    notify: (entries = []) => deliver?.(entries),
    restore: () => {
      globalThis.ResizeObserver = original;
    },
  };
}

test('WordTileWorkspace skips self-only height-echo resize observer callbacks when width is unchanged', async () => {
  const resize = stubManualResizeObserver();
  try {
    const { region, workspace } = renderFixedMatchWorkspace();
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
    resize.notify([
      resizeEntry(region, 776, 900),
      resizeEntry(workspace, 776, 900),
    ]);
    await settledPaint();
    expect(rectReads).toBe(1);
    expect(workspace.style.getPropertyValue('--word-tile-room')).toBe('900px');

    resize.notify([resizeEntry(workspace, 776, 880)]);
    await settledPaint();
    expect(rectReads).toBe(1);

    workspaceWidth = 500;
    resize.notify([resizeEntry(workspace, 500, 880)]);
    await settledPaint();
    expect(rectReads).toBe(2);
    expect(workspace.dataset['layout']).toBe('stacked');
  } finally {
    resize.restore();
  }
});

const COMPACT_CELLS = [
  {
    id: 'a1',
    letter: '',
    points: null,
    square: 'start' as const,
    state: 'empty' as const,
    label: 'a1, empty',
    detail: 'a1 · Start',
    enabled: true,
  },
  ...(['b1', 'a2', 'b2'] as const).map((id) => ({
    id,
    letter: '',
    points: null,
    square: null,
    state: 'empty' as const,
    label: `${id}, empty`,
    enabled: true,
  })),
];

function stubCompactViewportObservers(): {
  notify: () => void;
  restore: () => void;
} {
  const originalMatchMedia = window.matchMedia;
  const resize = stubManualResizeObserver();
  window.matchMedia = (query: string): MediaQueryList => {
    const media = originalMatchMedia.call(window, query);
    Object.defineProperty(media, 'matches', {
      configurable: true,
      value: query.includes('639px'),
    });
    return media;
  };
  return {
    notify: () => resize.notify([]),
    restore: () => {
      window.matchMedia = originalMatchMedia;
      resize.restore();
    },
  };
}

test('enlarged WordTileBoard sets scrollbar gutters before first paint so square details never shift later', async () => {
  const env = stubCompactViewportObservers();
  try {
    const view = render(() => (
      <WordTileBoard
        label="Word board"
        testId="game-session-board"
        columnLabels={['a', 'b']}
        rowLabels={['1', '2']}
        squareText={() => ''}
        cells={COMPACT_CELLS}
      />
    ));
    const viewport = view.container.querySelector<HTMLDivElement>(
      '[role="region"][data-enlarged="true"]'
    );
    if (!viewport) throw new Error('Missing enlarged WordTileBoard viewport');
    Object.defineProperty(viewport, 'clientWidth', {
      configurable: true,
      value: 375,
    });
    Object.defineProperty(viewport, 'offsetWidth', {
      configurable: true,
      value: 390,
    });
    Object.defineProperty(viewport, 'clientHeight', {
      configurable: true,
      value: 249,
    });
    Object.defineProperty(viewport, 'offsetHeight', {
      configurable: true,
      value: 264,
    });

    await Promise.resolve();
    expect(viewport.style.getPropertyValue('--word-tile-gutter-y')).toBe(
      '15px'
    );
    expect(
      viewport.parentElement?.style.getPropertyValue('--word-tile-gutter-x')
    ).toBe('15px');

    let cellRectReads = 0;
    const cell = viewport.querySelector<HTMLElement>('[data-index="3"]');
    if (cell) {
      cell.getBoundingClientRect = () => {
        cellRectReads += 1;
        return new DOMRect(0, 0, 44, 44);
      };
    }
    env.notify();
    expect(cellRectReads).toBe(0);
  } finally {
    env.restore();
  }
});

function renderCompactWordTileStage() {
  const view = render(() => (
    <div data-game-fixed="true">
      <div data-board-workspace="true">
        <div data-game-board="" data-testid="board-region">
          <div data-game-board-content="" data-testid="board-content">
            <WordTileWorkspace
              task="match"
              board={
                <WordTileBoard
                  label="Word board"
                  testId="game-session-board"
                  columnLabels={['a', 'b']}
                  rowLabels={['1', '2']}
                  squareText={() => ''}
                  cells={COMPACT_CELLS}
                />
              }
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
  const viewport = view.container.querySelector<HTMLDivElement>(
    '[role="region"][data-enlarged="true"]'
  );
  if (!workspace || !viewport)
    throw new Error('Missing WordTileWorkspace or viewport');
  Object.defineProperty(region, 'clientHeight', { value: 640 });
  Object.defineProperty(content, 'offsetHeight', { value: 640 });
  Object.defineProperty(workspace, 'offsetHeight', { value: 400 });
  Object.defineProperties(viewport, {
    clientWidth: { configurable: true, value: 375 },
    offsetWidth: { configurable: true, value: 390 },
    clientHeight: { configurable: true, value: 249 },
    offsetHeight: { configurable: true, value: 264 },
  });
  return { workspace, viewport };
}

test('enlarged WordTileBoard settles after WordTileWorkspace flushes data-fill and --word-tile-room', async () => {
  const env = stubCompactViewportObservers();
  try {
    const { workspace, viewport } = renderCompactWordTileStage();
    let gutterDuringWorkspaceRead: string | undefined;
    let fillDuringBoardRead: string | null | undefined;
    let roomDuringBoardRead: string | undefined;
    workspace.getBoundingClientRect = () => {
      gutterDuringWorkspaceRead = viewport.style.getPropertyValue(
        '--word-tile-gutter-y'
      );
      return new DOMRect(0, 0, 390, 400);
    };
    Object.defineProperty(viewport, 'clientWidth', {
      configurable: true,
      get: () => {
        if (fillDuringBoardRead === undefined) {
          fillDuringBoardRead = workspace.getAttribute('data-fill');
          roomDuringBoardRead =
            workspace.style.getPropertyValue('--word-tile-room');
        }
        return 375;
      },
    });

    await Promise.resolve();
    expect(gutterDuringWorkspaceRead).toBe('');
    expect(fillDuringBoardRead).toBe('true');
    expect(roomDuringBoardRead).toBe('640px');
    expect(viewport.style.getPropertyValue('--word-tile-gutter-y')).toBe(
      '15px'
    );
    expect(workspace.style.getPropertyValue('--word-tile-room')).toBe('640px');
  } finally {
    env.restore();
  }
});

test('enlarged WordTileBoard writes scroll offsets before gutter custom properties so centering never forces an extra layout', async () => {
  const env = stubCompactViewportObservers();
  try {
    const { viewport } = renderCompactWordTileStage();
    const order: string[] = [];
    const origSetProperty = viewport.style.setProperty.bind(viewport.style);
    viewport.style.setProperty = (name, value, priority) => {
      if (name === '--word-tile-gutter-y') order.push('gutter-y');
      origSetProperty(name, value, priority);
    };
    let scrollLeft = 0;
    let scrollTop = 0;
    Object.defineProperties(viewport, {
      scrollLeft: {
        configurable: true,
        get: () => scrollLeft,
        set: (value: number) => {
          scrollLeft = value;
          order.push('scrollLeft');
        },
      },
      scrollTop: {
        configurable: true,
        get: () => scrollTop,
        set: (value: number) => {
          scrollTop = value;
          order.push('scrollTop');
        },
      },
    });

    await Promise.resolve();
    expect(order).toEqual(['scrollLeft', 'scrollTop', 'gutter-y']);
  } finally {
    env.restore();
  }
});

test('fixed WordTileWorkspace size-contains its board before data-fill settles and enlarged WordTileBoard drops inline-size containment', () => {
  const workspaceCss = workbenchCss();
  expect(workspaceCss).toMatch(
    /:global\(\[data-game-fixed\] \[data-board-workspace\]\)\s+\.layout\s+\.board\s*\{\s*container-type:\s*size;\s*\}/
  );
  const boardCss = readFileSync(
    join(
      import.meta.dirname,
      '../src/word-tile-board/word-tile-board.module.css'
    ),
    'utf8'
  );
  expect(boardCss).toMatch(
    /\.board\[data-enlarged="true"\]\s*\{[^}]*container-type:\s*normal;/s
  );
});

test('WordTileWorkspace skips initial multi-target resize observer echo when dimensions already match settleBeforePaint', async () => {
  const resize = stubManualResizeObserver();
  try {
    const { region, workspace } = renderFixedMatchWorkspace();
    const content = workspace.parentElement;
    if (!content) throw new Error('Missing board content');
    Object.defineProperty(region, 'clientHeight', {
      configurable: true,
      value: 640,
    });
    Object.defineProperty(content, 'clientHeight', {
      configurable: true,
      value: 640,
    });
    let rectReads = 0;
    workspace.getBoundingClientRect = () => {
      rectReads += 1;
      return new DOMRect(0, 0, 390, 640);
    };

    await settledPaint();
    expect(rectReads).toBe(1);

    resize.notify([
      resizeEntry(workspace, 390, 640),
      resizeEntry(content, 390, 640),
      resizeEntry(region, 390, 640),
    ]);
    await settledPaint();
    expect(rectReads).toBe(1);

    Object.defineProperty(region, 'clientHeight', {
      configurable: true,
      value: 580,
    });
    resize.notify([resizeEntry(region, 390, 580)]);
    await settledPaint();
    expect(rectReads).toBe(2);
    expect(workspace.style.getPropertyValue('--word-tile-room')).toBe('580px');
  } finally {
    resize.restore();
  }
});
