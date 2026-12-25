import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PuzzleGameLog } from '@product/game-puzzle-client/puzzle-game-log';
import type { PuzzleGameLogEntry } from '@product/game-puzzle-shared/stats';

import { cleanup } from '@solidjs/testing-library';

afterEach(cleanup);

const none = (): void => undefined;

const STILL = {
  clock: { now: () => Date.parse('2023-11-14T22:00:00.000Z') },
  timers: {
    setTimeout: () => 0,
    clearTimeout: none,
    setInterval: () => 0,
    clearInterval: none,
  },
};

function plays(count: number): readonly PuzzleGameLogEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    puzzleId: `chess:${String(index)}`,
    puzzleRating: 1400 + (index % 200),
    outcome: index % 3 === 0 ? 'failed' : 'solved',
    ratingBefore: 1500,
    ratingAfter: 1508,
    delta: 8,
    rated: true,
    at: new Date(Date.UTC(2023, 10, 14) - index * 60_000).toISOString(),
  }));
}

test('a log of thousands of plays draws only the rows near the viewport', () => {
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <TaskContext
        scope="content"
        viewport={{ width: 390, height: 844 }}
        collection={{ width: 390, height: 844 }}
      >
        <PuzzleGameLog entries={plays(5_000)} onSelectEntry={none} />
      </TaskContext>
    </ClockProvider>
  ));

  const rows = container.querySelectorAll('[role="listitem"]');
  expect(rows.length).toBeGreaterThan(5);
  expect(rows.length).toBeLessThan(30);
  expect(container.querySelectorAll('*').length).toBeLessThan(1_500);
});
