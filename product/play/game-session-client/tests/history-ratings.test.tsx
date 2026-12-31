import { afterEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  createHistoryControls,
  type GameHistoryRow,
  GameHistoryScreenView,
} from '@product/game-session-client/game-history-screen-view';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

function rated(
  id: string,
  day: number,
  text: string,
  delta: number
): GameHistoryRow {
  return {
    id,
    players: [],
    label: id,
    endedAt: null,
    clock: '1d',
    outcome: delta > 0 ? 'won' : 'lost',
    ratingChange: delta,
    ratingSample: {
      pool: 'daily',
      time: Date.UTC(2026, 0, day),
      start: parseInt(text, 10),
      text,
      delta,
    },
  };
}

function mount(width: number, locale = 'en') {
  const clock = createHarnessClock();
  const opened: string[] = [];
  const rapid = rated('rapid', 4, '1700', 23);
  const records: GameHistoryRow[] = [
    rated('slow win', 1, '1500?', 26),
    rated('loss', 3, '1480', -12),
    rated('win', 2, '1500?', 16),
    {
      ...rapid,
      clock: '10+5',
      ratingSample: {
        start: 1700,
        text: '1700',
        pool: 'rapid',
        time: 5,
        delta: 23,
      },
    },
    { ...rapid, id: 'watched', outcome: null },
    { ...rapid, id: 'aborted', outcome: 'cancelled' },
  ];
  const controls = createHistoryControls();
  const i18n = setupI18n({ locale, messages: { [locale]: {} } });
  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={clock.clock} timers={clock.timers}>
        <TaskContext scope="content" viewport={{ width, height: 690 }}>
          <GameHistoryScreenView
            controls={controls}
            records={records}
            loading={false}
            statistics={{ wins: 3, losses: 1, draws: 0 }}
            onSelect={(id) => opened.push(id)}
          />
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));
  return { opened, back: controls.back };
}

function click(text: string) {
  fireEvent.click(
    screen.queryByRole('button', { name: text }) ?? screen.getByText(text)
  );
  flush();
}

for (const width of [320, 1280])
  test(
    'compare real starting ratings in start order and open the highest-impact games at ' +
      width,
    () => {
      const { opened, back } = mount(width);
      click('History menu');
      click('Compare results');
      click('Ratings');
      expect(screen.getAllByTestId('performance-group')).toHaveLength(2);
      click('Daily');
      expect(screen.getByTestId('history-rating-at-start').textContent).toBe(
        '1480'
      );
      expect(
        screen
          .getByTestId('history-rating-chart')
          .querySelector('polyline')
          ?.getAttribute('points')
      ).toBe('0,1 140,1 280,47');
      expect(
        screen.getByText('Net rating change in these games +30')
      ).toBeTruthy();
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(3);
      click('Review biggest gain (+26)');
      click('Review biggest loss (-12)');
      expect(opened).toEqual(['slow win', 'loss']);
      back()?.();
      flush();
      click('Rapid');
      expect(screen.queryByTestId('history-rating-chart')).toBeNull();
      expect(screen.getByTestId('history-rating-at-start').textContent).toBe(
        '1700'
      );
      expect(screen.getByTestId('game-history-record').textContent).toContain(
        'Started at 1700'
      );
    }
  );

test('narrow rating history without reusing pre-filter results', () => {
  mount(360);
  click('History menu');
  click('Compare results');
  click('Ratings');
  click('Daily');
  const query = screen.getByLabelText('Search game history');
  fireEvent.input(query, { target: { value: 'slow win' } });
  flush();
  expect(screen.getByTestId('history-rating-at-start').textContent).toBe(
    '1500?'
  );
  expect(screen.queryByTestId('history-rating-loss')).toBeNull();
  fireEvent.input(query, { target: { value: 'unmatched' } });
  flush();
  expect(screen.getByText('No rated games match this search.')).toBeTruthy();
  expect(screen.queryByTestId('history-rating-at-start')).toBeNull();
});

// regression: rating-dates-ignore-the-app-language
test('the rating history writes its first and last day in the language of the app', () => {
  mount(360, 'de');
  click('History menu');
  click('Compare results');
  click('Ratings');
  click('Daily');
  expect(screen.getByText(/01\.01\.2026 – 03\.01\.2026/)).toBeTruthy();
});
