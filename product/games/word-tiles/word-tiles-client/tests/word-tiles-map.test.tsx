import { expect, spyOn, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { WordTilesBoardView } from '@product/word-tiles-client/word-tiles-board-view';
import {
  CAT_AND_TOE,
  STORY_LEXICON,
  STORY_LEXICON_KEY,
} from '@product/word-tiles-client/word-tiles-board-view.example';
import {
  encodePosition,
  newPosition,
} from '@product/word-tiles-shared/word-tiles-position';

import { fireEvent, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

function renderMatch(drawToAnswer = () => false, interactive = true) {
  const { clock, timers } = createHarnessClock();
  return render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <WordTilesBoardView
          position={encodePosition({
            ...newPosition(2, STORY_LEXICON_KEY),
            board: CAT_AND_TOE,
          })}
          orientation="white"
          interactive={interactive}
          drawToAnswer={drawToAnswer()}
          sound={false}
          syncKey={0}
          testId="board-fixture"
          setup={null}
          hand={interactive ? '11,0,82,98,25,77,69' : null}
          committed={[]}
          commitment={null}
          onAction={() => {
            throw new Error('Locating must not submit a turn');
          }}
          lexicon={STORY_LEXICON}
          onRetryLexicon={() => undefined}
          random={() => 0.5}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

// regression: word-tiles-map-fine-target-detour
// regression: word-tiles-board-tools-focus-after-locator
test('fifteen-column CAT/TOE board reaches a remote intersection by keyboard without consuming a selected tile', () => {
  const view = renderMatch();
  const rack = view.getByTestId('board-fixture-rack-11');
  fireEvent.click(rack);
  expect(
    view.getByTestId('board-fixture-rack-11').getAttribute('aria-pressed')
  ).toBe('true');
  const details = view.getByTestId('board-fixture-square-details');
  // regression: word-tiles-square-details-raw-label
  expect(details.querySelector('[aria-hidden="true"]')?.textContent).toBe(
    'h8 · A 1'
  );
  expect(
    details.querySelector('[data-component="VisuallyHidden"]')?.textContent
  ).toBe('A 1, h8, committed');
  fireEvent.keyDown(view.getByTestId('board-fixture-cell-h8'), {
    key: 'End',
    ctrlKey: true,
  });
  expect(document.activeElement).toBe(
    view.getByTestId('board-fixture-cell-o15')
  );
  expect(view.queryByRole('dialog')).toBeNull();
  fireEvent.keyDown(view.getByTestId('board-fixture-cell-o15'), {
    key: 'Escape',
  });
  expect(document.activeElement).toBe(
    view.getByTestId('board-fixture-cell-o15')
  );
  expect(rack.getAttribute('aria-pressed')).toBe('true');
  expect(
    view.getByTestId('board-fixture-cell-o15').getAttribute('data-state')
  ).toBe('empty');
});

function touchPhone() {
  const match = window.matchMedia;
  const media: MediaQueryList[] = [];
  let landscape = false;
  let touch = false;
  window.matchMedia = (query) => {
    const result = match.call(window, query);
    if (query.includes('639px') || query.includes('pointer: coarse')) {
      Object.defineProperty(result, 'matches', {
        configurable: true,
        get: () =>
          query.includes('639px')
            ? !landscape
            : touch && (!query.includes('landscape') || landscape),
      });
      media.push(result);
    }
    return result;
  };
  const enableTouch = () => {
    touch = true;
    for (const query of media) query.dispatchEvent(new Event('change'));
    flush();
  };
  return {
    enableTouch,
    rotate() {
      landscape = !landscape;
      enableTouch();
    },
    restore() {
      window.matchMedia = match;
    },
  };
}

function boardSlot(board: HTMLElement, width: number, height: number) {
  const slot = board.closest('[data-word-tile-workspace] > *');
  if (!slot) throw new Error('Missing word board slot');
  Object.defineProperties(slot, {
    clientWidth: { value: width },
    clientHeight: { value: height },
  });
}

test('a sideways touch board keeps a staged tile, selection and focus while locating the next square', () => {
  const phone = touchPhone();
  try {
    const view = renderMatch();
    const board = view.getByTestId('board-fixture');
    boardSlot(board, 350, 341);
    const staged = view.getByTestId('board-fixture-cell-j8');
    fireEvent.click(view.getByTestId('board-fixture-rack-11'));
    staged.focus();
    fireEvent.click(staged);
    expect(staged.dataset['state']).toBe('tentative');
    const rack = view.getByTestId('board-fixture-rack-0');
    fireEvent.click(rack);
    staged.focus();
    expect(document.activeElement === staged).toBe(true);
    phone.rotate();
    expect(document.activeElement === staged).toBe(true);
    expect(board.dataset['enlarged']).toBe('true');
    expect(view.getByTestId('board-fixture-cell-j8') === staged).toBe(true);
    expect(board.hasAttribute('data-drop-board')).toBe(true);
    const toggle = view.getByRole('button', { name: 'Show whole board' });
    fireEvent.click(toggle);
    expect(board.dataset['enlarged']).toBe('false');
    expect(board.hasAttribute('data-drop-board')).toBe(false);
    expect(toggle.getAttribute('aria-label')).toBe('Enlarge board');
    fireEvent.click(staged);
    expect(staged.dataset['state']).toBe('tentative');
    expect(board.dataset['enlarged']).toBe('true');
    fireEvent.click(toggle);
    fireEvent.keyDown(staged, { key: 'End', ctrlKey: true });
    const edge = view.getByTestId('board-fixture-cell-o15');
    expect(document.activeElement === edge).toBe(true);
    expect(edge.getAttribute('aria-label')).toContain('Zoom');
    fireEvent.keyDown(edge, { key: 'A' });
    fireEvent.click(edge);
    expect(edge.dataset['state']).toBe('empty');
    expect(rack.getAttribute('aria-pressed')).toBe('true');
    expect(board.dataset['enlarged']).toBe('true');
    expect(document.activeElement === edge).toBe(true);
    expect(board.hasAttribute('data-drop-board')).toBe(true);
    fireEvent.click(edge);
    expect(edge.dataset['state']).toBe('tentative');
    expect(staged.dataset['state']).toBe('tentative');
    phone.rotate();
    expect(board.dataset['enlarged']).toBe('true');
    expect(view.getByTestId('board-fixture-zoom') === toggle).toBe(true);
  } finally {
    phone.restore();
  }
});

test('a portrait touch board returns to the chosen corner without using a selected blank', () => {
  const phone = touchPhone();
  try {
    const view = renderMatch();
    const board = view.getByTestId('board-fixture');
    boardSlot(board, 320, 330);
    phone.enableTouch();
    const blank = view.getByTestId('board-fixture-rack-98');
    const edge = view.getByTestId('board-fixture-cell-a1');
    fireEvent.click(blank);
    fireEvent.click(view.getByRole('button', { name: 'Show whole board' }));
    expect(board.dataset['enlarged']).toBe('false');
    expect(edge.getAttribute('aria-label')).toContain('Zoom to');
    fireEvent.click(edge);
    expect(board.dataset['enlarged']).toBe('true');
    expect(edge.dataset['state']).toBe('empty');
    expect(blank.getAttribute('aria-pressed')).toBe('true');
    expect(view.queryByRole('dialog')).toBeNull();
    expect(
      view.getByTestId('board-fixture-square-details').textContent
    ).toContain('a1');
  } finally {
    phone.restore();
  }
});

test('a touch board with room for all fifteen columns and rows already has a full view', () => {
  const phone = touchPhone();
  try {
    const view = renderMatch();
    const board = view.getByTestId('board-fixture');
    boardSlot(board, 900, 720);
    phone.rotate();
    expect(board.dataset['enlarged']).toBe('false');
    expect(view.queryByTestId('board-fixture-zoom')).toBeNull();
  } finally {
    phone.restore();
  }
});

async function settledBoard() {
  flush();
  for (let frame = 0; frame < 4; frame++) await Promise.resolve();
  flush();
}

function viewportResize() {
  const previous = globalThis.ResizeObserver;
  let notify: (() => void) | undefined;
  globalThis.ResizeObserver = class extends previous {
    private readonly emit: () => void;
    constructor(callback: ResizeObserverCallback) {
      super(callback);
      this.emit = () => callback([], this);
    }
    override observe(target: Element) {
      if (target.matches('[role="region"][data-enlarged]')) notify = this.emit;
      super.observe(target);
    }
  };
  return {
    notify: () => notify?.(),
    restore: () => {
      globalThis.ResizeObserver = previous;
    },
  };
}

function sizeViewport(view: ReturnType<typeof renderMatch>) {
  const viewport = view.getByRole('region', { name: 'Scrollable word board' });
  Object.defineProperties(viewport, {
    clientWidth: { value: 350 },
    offsetWidth: { value: 350 },
    clientHeight: { value: 297 },
    offsetHeight: { value: 297, configurable: true },
  });
  return viewport;
}

test('returning from the overview restores the pan and a draw prompt leaves the draft, zoom and pan alone', async () => {
  const phone = touchPhone();
  const resize = viewportResize();
  try {
    const [offered, offer] = createSignal(false);
    const view = renderMatch(offered);
    const board = view.getByTestId('board-fixture');
    boardSlot(board, 350, 341);
    const viewport = sizeViewport(view);
    phone.rotate();
    await settledBoard();
    offer(true);
    flush();
    expect(view.getByTestId('board-fixture-status').textContent).toContain(
      'Answer the draw offer'
    );
    offer(false);
    flush();
    const tile = view.getByTestId('board-fixture-cell-j8');
    fireEvent.click(view.getByTestId('board-fixture-rack-11'));
    fireEvent.click(tile);
    fireEvent.wheel(viewport);
    viewport.scrollTop = 180;
    viewport.scrollLeft = 315;
    const zoom = view.getByTestId('board-fixture-zoom');
    fireEvent.click(zoom);
    viewport.scrollLeft = 0;
    viewport.scrollTop = 0;
    fireEvent.click(zoom);
    await settledBoard();
    expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([315, 180]);
    Object.defineProperty(viewport, 'offsetHeight', { value: 301 });
    resize.notify();
    await waitFor(() =>
      expect(viewport.style.getPropertyValue('--word-tile-gutter-y')).toBe(
        '4px'
      )
    );
    expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([315, 180]);
    for (const incoming of [true, false]) {
      offer(incoming);
      await settledBoard();
      expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([315, 180]);
      expect(tile.dataset['state']).toBe('tentative');
      expect(board.dataset['enlarged']).toBe('true');
      expect(view.getAllByRole('button', { name: 'Play word' })).toHaveLength(
        1
      );
    }
  } finally {
    resize.restore();
    phone.restore();
  }
});

test('zooming to a square with a blank selected opens no chooser until placement, and exchange returns to the enlarged board', () => {
  const phone = touchPhone();
  try {
    const view = renderMatch();
    const board = view.getByTestId('board-fixture');
    boardSlot(board, 156, 271);
    phone.rotate();
    const tap = (key: string) =>
      fireEvent.click(view.getByTestId('board-fixture-' + key));
    tap('more');
    tap('exchange');
    tap('rack-11');
    expect(view.queryByTestId('board-fixture-submit')).toBeNull();
    tap('exchange-cancel');
    expect(board.dataset['enlarged']).toBe('true');
    tap('rack-98');
    tap('zoom');
    const edge = view.getByTestId('board-fixture-cell-a1');
    fireEvent.click(edge);
    expect(view.queryByRole('dialog')).toBeNull();
    expect(edge.dataset['state']).toBe('empty');
    expect(document.activeElement === edge).toBe(true);
    fireEvent.click(edge);
    fireEvent.click(
      view.getByRole('button', { name: 'Cancel blank placement' })
    );
    expect(edge.dataset['state']).toBe('empty');
    expect(document.activeElement === edge).toBe(true);
    tap('rack-98');
    fireEvent.click(edge);
    tap('blank-A');
    expect(edge.getAttribute('aria-label')).toContain('blank as A');
    expect(document.activeElement === edge).toBe(true);
  } finally {
    phone.restore();
  }
});

function drag(source: HTMLElement, pointerId: number, cancel = false) {
  const down = {
    pointerId,
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
    clientX: 60,
    clientY: 60,
  };
  const across = { ...down, clientX: 105 };
  fireEvent.pointerDown(source, down);
  fireEvent.pointerMove(source, across);
  if (cancel) fireEvent.pointerCancel(source, across);
  else fireEvent.pointerUp(source, across);
  flush();
}

test('overview ignores rack drops and tentative tile drags, and enlarged dragging can be cancelled or completed', () => {
  const phone = touchPhone();
  const hit = spyOn(document, 'elementFromPoint');
  try {
    const view = renderMatch();
    const board = view.getByTestId('board-fixture');
    boardSlot(board, 350, 341);
    phone.rotate();
    const zoom = view.getByTestId('board-fixture-zoom');
    const source = view.getByTestId('board-fixture-cell-j8');
    const next = view.getByTestId('board-fixture-cell-k8');
    fireEvent.click(view.getByTestId('board-fixture-rack-11'));
    fireEvent.click(source);
    hit.mockReturnValue(next);
    fireEvent.click(zoom);
    drag(view.getByTestId('board-fixture-rack-0'), 1);
    drag(source, 2);
    expect(next.dataset['state']).toBe('empty');
    expect(source.dataset['state']).toBe('tentative');
    expect(board.dataset['enlarged']).toBe('false');
    fireEvent.click(zoom);
    drag(source, 3, true);
    expect(next.dataset['state']).toBe('empty');
    expect(source.dataset['state']).toBe('tentative');
    drag(source, 4);
    expect(next.dataset['state']).toBe('tentative');
    expect(source.dataset['state']).toBe('empty');
    expect(board.querySelector('[data-lifted], [data-drop-target]')).toBeNull();
  } finally {
    hit.mockRestore();
    phone.restore();
  }
});

test('a sideways spectator keeps the full board without zoom or placement controls', () => {
  const phone = touchPhone();
  try {
    const view = renderMatch(() => false, false);
    const board = view.getByTestId('board-fixture');
    boardSlot(board, 350, 341);
    phone.rotate();
    expect(board.dataset['enlarged']).toBe('false');
    expect(board.hasAttribute('data-drop-board')).toBe(false);
    expect(
      board.querySelectorAll('[data-cell][aria-disabled="false"]')
    ).toHaveLength(0);
    expect(view.queryByTestId('board-fixture-zoom')).toBeNull();
  } finally {
    phone.restore();
  }
});

// regression: word-tiles-map-label-in-name
// regression: word-tiles-region-purpose-hidden
// regression: word-tiles-overview-unreadable-context
test('the scrollable phone board names each destination and shows its coordinates without a map', () => {
  const view = renderMatch();
  const viewport = view.getByRole('region', { name: 'Scrollable word board' });
  const board = view.getByRole('group', {
    name: 'Word board, fifteen columns and fifteen rows',
  });
  expect(viewport.contains(board)).toBe(true);
  expect(board.querySelectorAll('[data-cell]')).toHaveLength(225);
  expect(board.querySelectorAll('[data-axis="column"]')).toHaveLength(15);
  expect(board.querySelectorAll('[data-axis="row"]')).toHaveLength(15);
  for (const cell of board.querySelectorAll('[data-cell]')) {
    const label = cell.getAttribute('aria-label') ?? '';
    expect(label).toContain(
      cell.getAttribute('data-cell') ?? 'missing coordinate'
    );
    const visible = cell.textContent?.trim();
    if (visible) expect(label).toContain(visible);
  }
  const center = view.getByTestId('board-fixture-cell-h8');
  center.focus();
  fireEvent.keyDown(center, { key: 'Home', ctrlKey: true });
  expect(
    view.getByTestId('board-fixture-square-details').textContent
  ).toContain('a1');
});
