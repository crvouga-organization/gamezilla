import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  createHistoryControls,
  type GameHistoryRow,
  GameHistoryScreenView,
} from '@product/game-session-client/game-history-screen-view';
import { performanceGroups } from '@product/game-session-client/history-performance';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

function history(...outcomes: GameHistoryRow['outcome'][]): GameHistoryRow[] {
  return outcomes.map((outcome, index) => ({
    outcome,
    id: String(index),
    label: 'Game ' + String(index),
    players: [],
    endedAt: new Date(Date.UTC(2026, 4, 28 - index)).toISOString(),
  }));
}

test('compare ten at a time with the newest tied run first and no double-counted game on a boundary', () => {
  const rows = history(
    'won',
    'won',
    'draw',
    'won',
    'lost',
    'won',
    'won',
    'draw',
    'won',
    'lost',
    'draw',
    'draw',
    'lost',
    'draw',
    'draw',
    'lost',
    'draw',
    'lost',
    'won',
    'lost',
    'won'
  );
  const { games, choices } = performanceGroups(rows, 'form');
  expect(games.get('latest')).toEqual(rows.slice(0, 10));
  expect(games.get('previous')).toEqual(rows.slice(10, 20));
  expect(games.get('wins')).toEqual(rows.slice(0, 2));
  expect(games.get('unbeaten')).toEqual(rows.slice(0, 4));
  expect(choices.at(-1)).toMatchObject({ won: 3, draw: 1, lost: 0 });
});

test('skips watched, cooperative, aborted and undated games and keeps runs spanning two windows', () => {
  const rows = history(
    'lost',
    'lost',
    'lost',
    'lost',
    'lost',
    'lost',
    'lost',
    'lost',
    'lost',
    'won',
    'team',
    'cancelled',
    null,
    'lost',
    'lost',
    'won',
    'draw'
  );
  const { games } = performanceGroups(
    rows.map((row, i) => {
      if (i === 13) return { ...row, endedAt: null };
      if (i === 14) return { ...row, endedAt: 'unknown' };
      return row;
    }),
    'form'
  );
  expect(games.get('wins')?.map((r) => r.id)).toEqual(['9', '15']);
  expect(games.get('unbeaten')?.map((r) => r.id)).toEqual(['9', '15', '16']);
  expect(performanceGroups(history(null, 'team'), 'form').choices).toEqual([]);
});

for (const width of [320, 1280]) {
  test(
    'explore games in a run, then narrow it without stale results at ' + width,
    () => {
      const clock = createHarnessClock();
      const opened: string[] = [];
      const controls = createHistoryControls();
      renderWithI18n(() => (
        <ClockProvider clock={clock.clock} timers={clock.timers}>
          <TaskContext scope="content" viewport={{ width, height: 680 }}>
            <GameHistoryScreenView
              controls={controls}
              records={history('won', 'draw', 'won', 'lost', 'won', 'won')}
              loading={false}
              statistics={{ wins: 4, draws: 1, losses: 1 }}
              onSelect={(id) => opened.push(id)}
            />
          </TaskContext>
        </ClockProvider>
      ));
      for (const label of [
        'History menu',
        'Compare results',
        'Form',
        'Longest winning run',
      ]) {
        fireEvent.click(
          screen.queryByRole('button', { name: label }) ??
            screen.getByText(label)
        );
        flush();
      }
      const games = screen.getAllByTestId('game-history-record');
      expect(games).toHaveLength(2);
      const [first] = games;
      if (!first) throw new Error('Missing the latest win');
      fireEvent.click(first);
      expect(opened).toEqual(['4']);
      fireEvent.input(screen.getByLabelText('Search game history'), {
        target: { value: 'game 3' },
      });
      flush();
      expect(screen.queryByTestId('game-history-record')).toBeNull();
      controls.back()?.();
      flush();
      expect(screen.queryByText('Longest winning run')).toBeNull();
      fireEvent.click(screen.getByText('Latest games'));
      flush();
      fireEvent.click(screen.getByTestId('game-history-record'));
      expect(opened).toEqual(['4', '3']);
    }
  );
}
