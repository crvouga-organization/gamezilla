import { afterEach, expect, spyOn, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PuzzleMoveHistory } from '@product/game-puzzle-client/puzzle-move-history';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  mountPlay,
  SOLVED,
  VIEW,
} from './puzzle-practice/puzzle-feed/puzzle-feed-play-view-fixture';

afterEach(cleanup);

const PLIES = ['g6', 'Nxe5', 'Bxd1', 'Bxf7+', 'Ke7', 'Nd5#'].map(
  (label, plyIndex) => ({
    plyIndex,
    solveIdxAfter: plyIndex + 1,
    label,
    before: plyIndex % 2 === 0 ? 'b' : 'w',
  })
);

function mountSolvedLine() {
  const [selected, select] = createSignal(PLIES.length);
  mountPlay({
    ...SOLVED,
    line: {
      ...VIEW.line,
      plies: PLIES,
      awaiting: false,
      get selectedSolveIdx() {
        return selected();
      },
      nav: {
        canGoBack: true,
        get canGoForward() {
          return selected() < PLIES.length;
        },
        onNavigate: (intent) =>
          select((ply) => ply + (intent === 'back' ? -1 : 1)),
      },
    },
  });
}

test('the phone strip shows the mate on arrival and follows Previous and Next without taking focus or undoing a pan', async () => {
  const rect = HTMLElement.prototype.getBoundingClientRect;
  const geometry = spyOn(HTMLElement.prototype, 'getBoundingClientRect');
  const pageReveal = spyOn(HTMLElement.prototype, 'scrollIntoView');
  geometry.mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('scrollHorizontal'))
      return new DOMRect(12, 240, 260, 44);
    const match = /^puzzle-feed-move-ply-(\d+)$/.exec(
      this.dataset['testid'] ?? ''
    );
    if (!match) return rect.call(this);
    const offset = this.closest('.scrollHorizontal')?.scrollLeft ?? 0;
    return new DOMRect(24 + Number(match[1]) * 74 - offset, 250, 66, 24);
  });
  try {
    mountSolvedLine();
    const strip = screen.getByTestId('puzzle-feed-move-history');
    const view = present(
      strip.querySelector<HTMLElement>('.scrollHorizontal'),
      'scrolling phone strip'
    );
    const expectSelected = (ply: number) => {
      const move = screen.getByTestId(`puzzle-feed-move-ply-${ply}`);
      expect(move.getAttribute('aria-pressed')).toBe('true');
      const box = move.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(
        view.getBoundingClientRect().left
      );
      expect(box.right).toBeLessThanOrEqual(view.getBoundingClientRect().right);
    };
    const step = async (direction: 'back' | 'forward') => {
      fireEvent.click(screen.getByTestId(`puzzle-feed-move-nav-${direction}`));
      flush();
      await Promise.resolve();
    };
    expectSelected(5);
    expect(strip.contains(document.activeElement)).toBe(false);
    view.focus();
    view.scrollLeft = 0;
    fireEvent.scroll(view);
    await Promise.resolve();
    expect(view.scrollLeft).toBe(0);
    for (let ply = 4; ply >= 0; ply--) {
      await step('back');
      expectSelected(ply);
    }
    for (let ply = 1; ply <= 5; ply++) {
      await step('forward');
      expectSelected(ply);
    }
    expect(document.activeElement).toBe(view);
    expect(pageReveal).not.toHaveBeenCalled();
  } finally {
    geometry.mockRestore();
    pageReveal.mockRestore();
  }
});

// regression: puzzle-move-strip-shifts-page
test('the selected move is revealed inside the strip, never by scrolling the page', () => {
  const pageReveals: string[] = [];
  const original = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = function scrollIntoView(
    this: HTMLElement
  ): void {
    pageReveals.push(this.textContent ?? '');
  };
  const time = createHarnessClock();
  try {
    renderWithI18n(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
          <PuzzleMoveHistory
            plies={PLIES}
            selectedSolveIdx={PLIES.length}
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
    expect(pageReveals).toEqual([]);
  } finally {
    HTMLElement.prototype.scrollIntoView = original;
  }
});
