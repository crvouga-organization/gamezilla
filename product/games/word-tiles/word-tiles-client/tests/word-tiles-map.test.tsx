import { expect, test } from 'bun:test';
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

import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

function renderMatch(drawToAnswer = () => false) {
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
          interactive
          drawToAnswer={drawToAnswer()}
          sound={false}
          syncKey={0}
          testId="board-fixture"
          setup={null}
          hand="11,0,82,98,25,77,69"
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
  window.matchMedia = (query) => {
    const result = match.call(window, query);
    if (query.includes('639px') || query.includes('pointer: coarse')) {
      Object.defineProperty(result, 'matches', {
        configurable: true,
        get: () => query.includes('639px') ? !landscape : landscape,
      });
      media.push(result);
    }
    return result;
  };
  return {
    rotate() {
      landscape = !landscape;
      for (const query of media) query.dispatchEvent(new Event('change'));
      flush();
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
    clientWidth: {value: width},
    clientHeight: {value: height},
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
    phone.rotate();
    expect(board.dataset['enlarged']).toBe('true');
    expect(document.activeElement).toBe(staged);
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
    expect(document.activeElement).toBe(edge);
    expect(edge.getAttribute('aria-label')).toContain('Zoom');
    fireEvent.keyDown(edge, { key: 'A' });
    fireEvent.click(edge);
    expect(edge.dataset['state']).toBe('empty');
    expect(rack.getAttribute('aria-pressed')).toBe('true');
    expect(board.dataset['enlarged']).toBe('true');
    expect(document.activeElement).toBe(edge);
    expect(board.hasAttribute('data-drop-board')).toBe(true);
    fireEvent.click(edge);
    expect(edge.dataset['state']).toBe('tentative');
    expect(staged.dataset['state']).toBe('tentative');
    phone.rotate();
    expect(board.dataset['enlarged']).toBe('true');
    expect(view.queryByTestId('board-fixture-zoom')).toBeNull();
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
