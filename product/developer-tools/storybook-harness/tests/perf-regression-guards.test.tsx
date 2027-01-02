// @io-wall-ok timers
import { expect, spyOn, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Combobox } from '@platform/ui-client/combobox';
import { attachElement } from '@platform/ui-client/element-handle';
import { FloatingMenu } from '@platform/ui-client/floating-menu';
import { FocusTrap } from '@platform/ui-client/focus-trap';
import { CheckIcon } from '@platform/ui-client/icons';
import { createMeasure } from '@platform/ui-client/measure';
import { ModalBackdrop } from '@platform/ui-client/modal-backdrop';
import { ModalContent } from '@platform/ui-client/modal-content';
import { ModalHeader } from '@platform/ui-client/modal-parts';
import { ModalRoot } from '@platform/ui-client/modal-root';
import { ScreenBase } from '@platform/ui-client/screen-base';
import {
  KeepAlivePane,
  ScreenFocusProvider,
  useScreenFocus,
} from '@platform/ui-client/screen-focus';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import {
  ThemeProvider,
  useThemeLayout,
} from '@platform/ui-client/theme-context';
import { GameHubDeck } from '@product/game-ui-client/game-subject';
import { SpaceHomeDeck } from '@product/space-ui-client/visit';
import { fireEvent, render, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, flush, Show } from 'solid-js';
import { renderUi } from './render';

const REPO_ROOT = resolve(import.meta.dirname, '../../../..');
const MAX_CSS_WALK_DIRS = 5000;

function collectSourceFiles(
  rootDir: string,
  extensions: readonly string[]
): string[] {
  const out: string[] = [];
  const stack: string[] = [rootDir];
  for (let step = 0; step < MAX_CSS_WALK_DIRS && stack.length > 0; step++) {
    const dir = stack.pop();
    if (dir === undefined) break;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (
        entry.name === 'node_modules' ||
        entry.name === 'dist' ||
        entry.name === '.cache'
      ) {
        continue;
      }
      const full = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (extensions.some((ext) => entry.name.endsWith(ext)))
        out.push(full);
    }
  }
  return out;
}

function collectCssFiles(rootDir: string): string[] {
  return collectSourceFiles(rootDir, ['.css']);
}

function makeResizeEntry(
  target: Element,
  width: number,
  height: number
): ResizeObserverEntry {
  const size: ResizeObserverSize = { inlineSize: width, blockSize: height };
  return {
    target,
    borderBoxSize: [size],
    contentBoxSize: [size],
    devicePixelContentBoxSize: [size],
    contentRect: {
      x: 0,
      y: 0,
      width,
      height,
      top: 0,
      left: 0,
      right: width,
      bottom: height,
      toJSON: () => ({}),
    },
  };
}

function installMockResizeObserver(): {
  readonly emit: (target: Element, width: number, height: number) => void;
  readonly restore: () => void;
} {
  const callbacks: ResizeObserverCallback[] = [];
  const OriginalRO = globalThis.ResizeObserver;
  const origRaf = window.requestAnimationFrame;
  const rafQueue: FrameRequestCallback[] = [];
  window.requestAnimationFrame = (cb) => {
    rafQueue.push(cb);
    return rafQueue.length;
  };
  class MockRO implements ResizeObserver {
    constructor(cb: ResizeObserverCallback) {
      callbacks.push(cb);
    }
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  const stubObserver = new MockRO(() => undefined);
  globalThis.ResizeObserver = MockRO;
  return {
    emit(target, width, height) {
      const entry = makeResizeEntry(target, width, height);
      for (const cb of callbacks) cb([entry], stubObserver);
      for (const cb of rafQueue.splice(0)) cb(16);
      flush();
    },
    restore() {
      globalThis.ResizeObserver = OriginalRO;
      window.requestAnimationFrame = origRaf;
    },
  };
}

test('KeepAlivePane freezes ThemeLayout updates while hidden and catches up on activation', () => {
  const ro = installMockResizeObserver();
  try {
    const [active, setActive] = createSignal(true);
    const observedWidths: number[] = [];

    function Reader(): JSX.Element {
      const theme = useThemeLayout();
      createEffect(
        () => theme.layout().width,
        (width) => {
          observedWidths.push(width);
        }
      );
      return <span data-testid="reader-width">{theme.layout().width}</span>;
    }

    render(() => (
      <ThemeProvider colorScheme="dark">
        <KeepAlivePane active={active} paneId="frozen-test">
          <Reader />
        </KeepAlivePane>
      </ThemeProvider>
    ));

    ro.emit(document.body, 390, 844);
    const initialCount = observedWidths.length;
    expect(observedWidths.at(-1)).toBe(390);

    setActive(false);
    flush();
    ro.emit(document.body, 844, 390);
    ro.emit(document.body, 1440, 900);
    expect(observedWidths).toHaveLength(initialCount);

    setActive(true);
    flush();
    expect(observedWidths.at(-1)).toBe(1440);
    expect(screen.getByTestId('reader-width')).toHaveTextContent('1440');
  } finally {
    ro.restore();
  }
});

test('SpaceHomeDeck keeps Space Home mounted across game open and Back', () => {
  const [atHome, setAtHome] = createSignal(true);
  let homeMounts = 0;
  function Home(): JSX.Element {
    homeMounts++;
    return <div data-testid="home-sentinel">Home</div>;
  }

  renderUi(() => (
    <SpaceHomeDeck showingHome={atHome} home={() => <Home />}>
      <Show when={!atHome()}>
        <div data-testid="game-sentinel">Game</div>
      </Show>
    </SpaceHomeDeck>
  ));

  const firstNode = screen.getByTestId('home-sentinel');
  expect(homeMounts).toBe(1);

  setAtHome(false);
  flush();
  expect(screen.getByTestId('game-sentinel')).toBeInTheDocument();
  expect(homeMounts).toBe(1);

  setAtHome(true);
  flush();
  expect(screen.getByTestId('home-sentinel')).toBe(firstNode);
  expect(homeMounts).toBe(1);
});

test('GameHubDeck keeps game preview hub mounted across sub-screen open and Back', () => {
  const [atHub, setAtHub] = createSignal(true);
  let hubMounts = 0;
  function Hub(): JSX.Element {
    hubMounts++;
    return <div data-testid="hub-sentinel">Choices</div>;
  }

  renderUi(() => (
    <GameHubDeck paneId="test-hub" showingHub={atHub} hub={() => <Hub />}>
      <Show when={!atHub()}>
        <div data-testid="subscreen-sentinel">Setup</div>
      </Show>
    </GameHubDeck>
  ));

  const firstNode = screen.getByTestId('hub-sentinel');
  expect(hubMounts).toBe(1);

  setAtHub(false);
  flush();
  expect(screen.getByTestId('subscreen-sentinel')).toBeInTheDocument();
  setAtHub(true);
  flush();
  expect(screen.getByTestId('hub-sentinel')).toBe(firstNode);
  expect(hubMounts).toBe(1);
});

test('useScreenFocus tracks focus in O(1) without scanning querySelectorAll("*")', () => {
  const [active, setActive] = createSignal(true);
  function Pane(): JSX.Element {
    let root: HTMLDivElement | undefined;
    useScreenFocus(
      () => root,
      () => 'test-screen'
    );
    return (
      <div ref={root}>
        <h1>Heading</h1>
        <button type="button" data-testid="focus-target">
          Go
        </button>
      </div>
    );
  }

  const { container } = renderUi(() => (
    <ScreenFocusProvider>
      <KeepAlivePane active={active} paneId="focus-pane">
        <Pane />
      </KeepAlivePane>
    </ScreenFocusProvider>
  ));

  const button = screen.getByTestId('focus-target');
  const qsaSpy = spyOn(container, 'querySelectorAll');
  const docQsaSpy = spyOn(document, 'querySelectorAll');
  try {
    button.focus();
    fireEvent.focusIn(button);
    setActive(false);
    flush();
    setActive(true);
    flush();
    const starScans = [...qsaSpy.mock.calls, ...docQsaSpy.mock.calls].filter(
      (args) => args[0] === '*'
    );
    expect(starScans).toHaveLength(0);
  } finally {
    qsaSpy.mockRestore();
    docQsaSpy.mockRestore();
  }
});

test('ScreenBase defers initial scroll-edge check to requestAnimationFrame on mount', () => {
  const rafSpy = spyOn(window, 'requestAnimationFrame');
  try {
    renderUi(
      () => (
        <ScreenBase
          screenId="scroll-edge-guard"
          breadcrumbs={[{ name: 'Home' }]}
          scroll
          content={() => <div>Body</div>}
        />
      ),
      { width: 390, height: 844 }
    );
    expect(rafSpy).toHaveBeenCalled();
  } finally {
    rafSpy.mockRestore();
  }
});

test('FocusTrap and FloatingMenu open without calling Element.getAnimations()', () => {
  const getAnimationsSpy = spyOn(Element.prototype, 'getAnimations');
  try {
    const [menuOpen, setMenuOpen] = createSignal(false);
    renderUi(() => (
      <SurfaceStackProvider>
        <FocusTrap active label="Dialog">
          <button type="button">Inside</button>
        </FocusTrap>
        <FloatingMenu
          open={menuOpen()}
          onClose={() => setMenuOpen(false)}
          anchor={{ x: 10, y: 10, width: 40, height: 40 }}
          aria-label="Menu"
          content={{
            rows: [
              {
                type: 'item',
                id: 'a',
                label: 'Action',
                icon: CheckIcon,
                onClick: () => undefined,
              },
            ],
          }}
        />
        <button
          type="button"
          data-testid="menu-trigger"
          onClick={() => setMenuOpen(true)}
        >
          Open
        </button>
      </SurfaceStackProvider>
    ));
    fireEvent.click(screen.getByTestId('menu-trigger'));
    flush();
    expect(getAnimationsSpy).not.toHaveBeenCalled();
  } finally {
    getAnimationsSpy.mockRestore();
  }
});

test('createMeasure reads ResizeObserverEntry.borderBoxSize without calling getBoundingClientRect()', () => {
  const ro = installMockResizeObserver();
  try {
    let widthVal = () => 0;
    function Measured(): JSX.Element {
      const m = createMeasure('resize');
      widthVal = m.width;
      return (
        <div
          data-testid="measured-box"
          ref={(el) => attachElement(m.target, el)}
        />
      );
    }
    renderUi(() => <Measured />);
    const hostEl = screen.getByTestId('measured-box');
    const rectSpy = spyOn(hostEl, 'getBoundingClientRect');
    try {
      ro.emit(hostEl, 420, 280);
      expect(widthVal()).toBe(420);
      expect(rectSpy).not.toHaveBeenCalled();
    } finally {
      rectSpy.mockRestore();
    }
  } finally {
    ro.restore();
  }
});

test('closed Combobox lazily defers mounting its surface until first open', () => {
  renderUi(() => (
    <SurfaceStackProvider>
      <Combobox
        label="Colour"
        options={[
          { value: 'red', label: 'Red' },
          { value: 'blue', label: 'Blue' },
        ]}
        value="red"
        onValueChange={() => undefined}
      />
    </SurfaceStackProvider>
  ));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(document.querySelector('[data-component="ComboboxList"]')).toBeNull();
});

const FORBIDDEN_HAS_PATTERNS: readonly {
  readonly label: string;
  readonly pattern: RegExp;
}[] = [
  { label: ':has(...:empty)', pattern: /:has\([^)]*:empty\b/ },
  { label: ':has(...:nth-*)', pattern: /:has\([^)]*:nth-/ },
  { label: 'universal :has(*)', pattern: /:has\([^)]*\*|\*:has\(/ },
  { label: 'bare-tag :has()', pattern: /:has\(\s*(?:p|div|span|button|li)\b/ },
  {
    label: ':has([data-component="P"])',
    pattern: /:has\(\s*\[data-component="P"\]/,
  },
  {
    label: ':has(> [data-component="Icon"])',
    pattern: /:has\(\s*>\s*\[data-component="Icon"\]/,
  },
  {
    label: 'universal right-hand selector after :has()',
    pattern: /:has\([^)]+\)[^{};]*[>~+ ]\s*\*(?![a-zA-Z0-9_-])/,
  },
  {
    label: 'universal subject :has()',
    pattern: /[>~+]\s*:has\(/,
  },
  {
    label: 'bare div:first-child right-hand selector after :has()',
    pattern: /:has\([^)]+\)[^{};]*>\s*div:first-child\b/,
  },
  {
    label: 'broad tag :is(div|button, ...) right-hand selector after :has()',
    pattern: /:has\([^)]+\)[^{};]*>\s*:is\(\s*(?:div|button)\b/,
  },
];

function scanCssFileForHasViolations(file: string): string[] {
  const stripped = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const relPath = file.slice(REPO_ROOT.length + 1);
  return FORBIDDEN_HAS_PATTERNS.filter((rule) =>
    rule.pattern.test(stripped)
  ).map((rule) => `${relPath}: ${rule.label}`);
}

// regression: nightly-puzzle-actions-universal-has
test('audited UI and game CSS modules contain zero global-invalidation :has() patterns', () => {
  const auditedRoots = [
    'platform/ui/ui-client/src',
    'product/spaces/space-ui-client/src',
    'product/spaces/space-setup-client/src',
    'product/play/game-ui-client/src',
    'product/play/game-board-ui-client/src',
    'product/games/chess/chess-board-client/src',
    'product/games/sokoban/sokoban-board-client/src',
    'product/games/quoridor/quoridor-board-client/src',
  ];
  const violations = auditedRoots.flatMap((rel) =>
    collectCssFiles(join(REPO_ROOT, rel)).flatMap(scanCssFileForHasViolations)
  );
  expect(violations).toEqual([]);
});

const FORBIDDEN_ACTIVE_CSS_PATTERNS: readonly {
  readonly label: string;
  readonly pattern: RegExp;
}[] = [
  {
    label: 'unqualified child :active combinator (> :active)',
    pattern: />\s*:active\b/,
  },
  {
    label: 'bare-tag descendant after :is(...:active...)',
    pattern: /:is\([^)]*:active[^)]*\)\s*>\s*(?:span|div|button|p|li)\b/,
  },
];

function scanCssFileForActiveViolations(file: string): string[] {
  const stripped = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const relPath = file.slice(REPO_ROOT.length + 1);
  return FORBIDDEN_ACTIVE_CSS_PATTERNS.filter((rule) =>
    rule.pattern.test(stripped)
  ).map((rule) => `${relPath}: ${rule.label}`);
}

test('audited UI and game sources contain zero global-invalidation :active patterns', () => {
  const auditedRoots = [
    'platform/ui/ui-client/src',
    'product/spaces/space-ui-client/src',
    'product/spaces/space-setup-client/src',
    'product/play/game-ui-client/src',
    'product/play/game-board-ui-client/src',
    'product/games/chess/chess-board-client/src',
    'product/games/sokoban/sokoban-board-client/src',
    'product/games/quoridor/quoridor-board-client/src',
  ];
  const cssViolations = auditedRoots.flatMap((rel) =>
    collectCssFiles(join(REPO_ROOT, rel)).flatMap(
      scanCssFileForActiveViolations
    )
  );
  const tsViolations = auditedRoots.flatMap((rel) =>
    collectSourceFiles(join(REPO_ROOT, rel), ['.ts', '.tsx'])
      .filter((file) => readFileSync(file, 'utf8').includes('group-active:'))
      .map(
        (file) =>
          `${file.slice(REPO_ROOT.length + 1)}: Tailwind group-active: (:where(.group):active *)`
      )
  );
  expect([...cssViolations, ...tsViolations]).toEqual([]);
});

function createPaintedFrame(): {
  readonly clock: ReturnType<typeof createHarnessClock>['clock'];
  readonly timers: ReturnType<typeof createHarnessClock>['timers'];
  readonly frame: FramePort;
  readonly paintThenRun: () => void;
} {
  const { clock, timers } = createHarnessClock();
  const waiting = new Map<number, (at: number) => void>();
  let nextHandle = 0;
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      nextHandle += 1;
      waiting.set(nextHandle, callback);
      return nextHandle;
    },
    cancel: (handle) => {
      waiting.delete(handle);
    },
  };
  return {
    clock,
    timers,
    frame,
    paintThenRun: () => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const cb of due) cb(0);
      clock.advance(0);
      flush();
    },
  };
}

test('ModalRoot closing defers Element.getAnimations() until after paint', () => {
  const { clock, timers, frame, paintThenRun } = createPaintedFrame();
  const getAnimationsSpy = spyOn(
    HTMLElement.prototype,
    'getAnimations'
  ).mockReturnValue([]);
  try {
    const [open, setOpen] = createSignal(true);
    renderUi(() => (
      <ClockProvider clock={clock} timers={timers} frame={frame}>
        <SurfaceStackProvider>
          <ModalRoot visible={open()} onRequestClose={() => setOpen(false)}>
            <ModalBackdrop onClick={() => setOpen(false)}>
              <ModalContent>
                <ModalHeader title="Details" />
              </ModalContent>
            </ModalBackdrop>
          </ModalRoot>
        </SurfaceStackProvider>
      </ClockProvider>
    ));

    setOpen(false);
    flush();
    const root = document.querySelector('[data-component="ModalRoot"]');
    expect(root).toHaveAttribute('data-ending-style');
    expect(root).toHaveAttribute('inert');
    expect(getAnimationsSpy).not.toHaveBeenCalled();

    setOpen(true);
    flush();
    paintThenRun();
    expect(getAnimationsSpy).not.toHaveBeenCalled();
    expect(
      document.querySelector('[data-component="ModalRoot"]')
    ).not.toBeNull();

    setOpen(false);
    flush();
    expect(getAnimationsSpy).not.toHaveBeenCalled();
    paintThenRun();
    expect(getAnimationsSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-component="ModalRoot"]')).toBeNull();
  } finally {
    getAnimationsSpy.mockRestore();
  }
});
