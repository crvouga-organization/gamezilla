import { afterEach, expect, test } from 'bun:test';
import { PuzzleMoveHistory } from '@product/game-puzzle-client/puzzle-move-history';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import { cleanup } from '@solidjs/testing-library';

afterEach(cleanup);

const PLIES = [
  { plyIndex: 1, solveIdxAfter: 2, label: 'g6', before: 'b' },
  { plyIndex: 2, solveIdxAfter: 3, label: 'Nxe5', before: 'w' },
  { plyIndex: 3, solveIdxAfter: 4, label: 'Bxd1', before: 'b' },
];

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
            selectedSolveIdx={4}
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
