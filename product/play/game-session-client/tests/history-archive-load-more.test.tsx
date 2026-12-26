import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type { SavedGames } from '@product/game-session-client/archive-controls';
import {
  createHistoryControls,
  type GameHistoryRow,
  GameHistoryScreenView,
} from '@product/game-session-client/game-history-screen-view';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

const saved: SavedGames = {
  active: () => false,
  toggle: () => undefined,
  ready: () => true,
  failed: () => false,
  loadFailed: () => false,
  retry: () => undefined,
};

function records(): GameHistoryRow[] {
  return Array.from({ length: 24 }, (_, index) => ({
    id: `game-many-${String(24 - index)}`,
    players: [
      { person: 'jordan', plainName: 'jordan_plays', bot: false, local: false },
    ],
    outcome: 'won' as const,
    label: 'By four in a row',
    endedAt: new Date(Date.UTC(2026, 4, 28 - index)).toISOString(),
  }));
}

function mount(count: number) {
  const clock = createHarnessClock();
  let loads = 0;
  renderWithI18n(() => (
    <ClockProvider clock={clock.clock} timers={clock.timers}>
      <TaskContext scope="content" viewport={{ width: 1440, height: 900 }}>
        <GameHistoryScreenView
          controls={createHistoryControls()}
          bookmarks={saved}
          loading={false}
          records={records().slice(0, count)}
          statistics={{ wins: count, losses: 0, draws: 0 }}
          onLoadMore={() => {
            loads += 1;
          }}
          onWeekly={() => undefined}
          onTournaments={() => undefined}
          onSelect={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return () => loads;
}

for (const count of [1, 5, 6, 24]) {
  test('archive placement of search tools for ' + count + ' games', () => {
    mount(count);
    const list = screen.getByTestId('game-history-records');
    const search = screen.getByLabelText('Search game history');
    const chips = screen.getByRole('radiogroup', {
      name: 'Show games by result',
    });
    expect(
      search.compareDocumentPosition(chips) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      chips.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
  });
}

test('archive load older games calls onLoadMore', () => {
  const loads = mount(24);
  fireEvent.click(screen.getByTestId('game-history-load-more'));
  flush();
  expect(loads()).toBe(1);
});
