import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { StudyPosition } from '@product/game-companion-client/review';
import { PuzzleMoveHistory } from '@product/game-puzzle-client/puzzle-move-history';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  mount,
  mountPlay,
  VIEW,
} from './puzzle-practice/puzzle-feed/puzzle-feed-play-view-fixture';

afterEach(cleanup);

function expectCompactSteps() {
  const back = screen.getByTestId('puzzle-feed-move-nav-back');
  expect(back).toHaveTextContent('Back');
  expect(back).toHaveAccessibleName('Back · Previous move');
  expect(
    screen.getByTestId('puzzle-feed-move-nav-forward')
  ).toHaveAccessibleName('Next move');
}

test('compact play and review keep labelled steps beside a scrolling line', () => {
  mountPlay();
  expectCompactSteps();
  cleanup();
  const sought: number[] = [];
  const steps: string[] = [];
  const nav = {
    ...VIEW.line.nav,
    onNavigate: (intent: string) => steps.push(intent),
  };
  mount(
    () => (
      <StudyPosition
        ready
        supportsMoveBrowsing
        navigation={nav}
        scope="review"
        testId="review"
        moves={
          <PuzzleMoveHistory
            plies={VIEW.line.plies}
            selectedSolveIdx={VIEW.line.selectedSolveIdx}
            interactive={VIEW.line.interactive}
            writing={VIEW.line.writing}
            nav={nav}
            awaiting={false}
            onSeek={(index) => sought.push(index)}
          />
        }
      >
        {null}
      </StudyPosition>
    ),
    320
  );
  expectCompactSteps();
  const strip = screen.getByTestId('puzzle-feed-move-history');
  expect(strip).toHaveAttribute('data-overflow', 'scroll');
  const view = strip.querySelector('[data-component="ScrollView"]');
  const first = screen.getByTestId('puzzle-feed-move-ply-0');
  expect(view).toContainElement(first);
  fireEvent.click(screen.getByTestId('puzzle-feed-move-ply-1'));
  fireEvent.click(first);
  expect(sought).toEqual([1]);
  fireEvent.pointerDown(strip, { clientX: 10, clientY: 20 });
  fireEvent.pointerCancel(strip);
  fireEvent.pointerUp(strip, { clientX: 90, clientY: 20 });
  expect(steps).toEqual([]);
  fireEvent.pointerDown(strip, { clientX: 10, clientY: 20 });
  fireEvent.pointerUp(strip, { clientX: 90, clientY: 20 });
  expect(steps).toEqual(['back']);
});

test('icon-only replay steps keep their action names', () => {
  mountPlay({}, 1440);
  const back = screen.getByTestId('puzzle-feed-move-nav-back');
  expect(back).toHaveAccessibleName('Previous move');
  expect(back.textContent).toBe('');
});

test('revealing a solution keeps a single selectable move list on a phone', () => {
  const sought: number[] = [];
  mountPlay(
    {
      status: 'revealed',
      line: {
        ...VIEW.line,
        awaiting: false,
        onSeek: (index) => sought.push(index),
      },
    },
    320
  );
  fireEvent.click(screen.getByTestId('puzzle-feed-move-ply-0'));
  expect(sought).toEqual([1]);
  expect(screen.getAllByTestId('puzzle-feed-move-history')).toHaveLength(1);
});

const PLIES = [
  { plyIndex: 1, solveIdxAfter: 2, label: 'Nxe5', before: 'w' },
  { plyIndex: 2, solveIdxAfter: 3, label: 'Bxd1', before: 'b' },
];

// regression: puzzle-moves-label-wraps
test('the move list is named on its own row, over moves that wrap rather than clip', () => {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <PuzzleMoveHistory
          plies={PLIES}
          selectedSolveIdx={3}
          interactive
          onSeek={() => undefined}
          nav={{
            canGoBack: true,
            canGoForward: false,
            onNavigate: () => undefined,
          }}
          writing={{
            notation: () => 'san',
            format: (label) => label,
            moveNumber: () => null,
          }}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const label = screen.getByTestId('puzzle-feed-moves-label');
  expect(label.className).toContain('whitespace-nowrap');
  const column = screen.getByTestId('puzzle-feed-moves');
  expect(column.getAttribute('data-component')).toBe('StackVertical');
  expect(label.parentElement?.parentElement).toBe(column);
  expect(column.firstElementChild?.contains(label)).toBe(true);
  const strip = screen.getByTestId('puzzle-feed-move-history');
  expect(strip.contains(label)).toBe(false);
  expect(strip.getAttribute('data-overflow')).toBe('wrap');
  expect(strip.querySelector('[data-component="ScrollView"]')).toBeNull();
  expect(strip.contains(screen.getByTestId('puzzle-feed-move-nav-back'))).toBe(
    false
  );
  expect(
    label.parentElement?.contains(
      screen.getByTestId('puzzle-feed-move-nav-back')
    )
  ).toBe(true);
});

// regression: move-nav-styles-differ
test("the puzzle's steps are quiet at the latest move and plated while reviewing", () => {
  const plated = (canGoForward: boolean): boolean => {
    const time = createHarnessClock();
    renderWithI18n(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
          <PuzzleMoveHistory
            plies={PLIES}
            selectedSolveIdx={canGoForward ? 2 : 3}
            interactive
            onSeek={() => undefined}
            nav={{ canGoBack: true, canGoForward, onNavigate: () => undefined }}
            writing={{
              notation: () => 'san',
              format: (label) => label,
              moveNumber: () => null,
            }}
          />
        </TaskContext>
      </ClockProvider>
    ));
    const shown = !screen
      .getByTestId('puzzle-feed-move-nav-back')
      .innerHTML.includes('background-color: transparent');
    cleanup();
    return shown;
  };
  expect(plated(false)).toBe(false);
  expect(plated(true)).toBe(true);
});

function mountLine(awaiting: boolean): void {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 1440, height: 900 }}>
        <PuzzleMoveHistory
          plies={PLIES.slice(0, 1)}
          selectedSolveIdx={2}
          interactive
          awaiting={awaiting}
          onSeek={() => undefined}
          nav={{
            canGoBack: true,
            canGoForward: false,
            onNavigate: () => undefined,
          }}
          writing={{
            notation: () => 'san',
            format: (label) => label,
            moveNumber: () => null,
          }}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

// regression: puzzle-move-list-lone-chip
test("while the solver is to move, a 'Your move' slot follows the last move", () => {
  mountLine(true);
  const strip = screen.getByTestId('puzzle-feed-move-history');
  const slot = screen.getByTestId('puzzle-feed-move-slot');
  expect(strip.contains(slot)).toBe(true);
  expect(slot.textContent).toBe('Your move');
  expect(slot.getAttribute('data-component')).toBe('MoveStripSlot');
  const ply = screen.getByTestId('puzzle-feed-move-ply-1');
  expect(
    (ply.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  ).toBe(true);
});

test('reviewing or finished, no slot follows the moves', () => {
  mountLine(false);
  expect(screen.queryByTestId('puzzle-feed-move-slot')).toBeNull();
});

test('seeking a long puzzle line keeps the selected chip and its absolute move number', () => {
  const time = createHarnessClock();
  const [selected, seek] = createSignal(150);
  const plies = Array.from({ length: 300 }, (_, plyIndex) => ({
    plyIndex,
    solveIdxAfter: plyIndex + 1,
    label: 'Move ' + String(plyIndex),
    before: 'w',
  }));
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <PuzzleMoveHistory
          plies={plies}
          selectedSolveIdx={selected()}
          interactive
          onSeek={seek}
          nav={{
            canGoBack: true,
            canGoForward: true,
            onNavigate: () => undefined,
          }}
          writing={{
            notation: () => 'san',
            format: (label) => label,
            moveNumber: () => null,
          }}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const button = screen.getByTestId('puzzle-feed-move-ply-149');
  button.focus();
  expect(
    screen.getByTestId('puzzle-feed-move-history').querySelectorAll('button')
      .length
  ).toBeLessThanOrEqual(40);
  fireEvent.click(screen.getByTestId('puzzle-feed-move-ply-150'));
  flush();
  expect(selected()).toBe(151);
  expect(document.activeElement).toBe(button);
  seek(300);
  flush();
  expect(screen.getByTestId('puzzle-feed-move-ply-299')).toHaveTextContent(
    'Move 299'
  );
  seek(0);
  flush();
  expect(screen.getByTestId('puzzle-feed-move-ply-0')).toHaveTextContent(
    'Move 0'
  );
});
