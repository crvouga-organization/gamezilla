import { afterEach, expect, test } from 'bun:test';
import {
  createHistoryControls,
  type GameHistoryRow,
  GameHistoryScreenView,
} from '@libs/game-session-client-ts/game-history-screen-view';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

function mountArchive(withTakebacks = false) {
  const clock = createHarnessClock();
  const opened: string[] = [];
  const person = { person: 'sam', plainName: 'Sam', bot: false, local: false };
  const rewound: true | undefined = withTakebacks ? true : undefined;
  const records: GameHistoryRow[] = (
    [
      { id: 'gain', outcome: 'won', matched: true, ratingChange: 8 },
      {
        id: 'bot',
        matched: false,
        rewound,
        outcome: 'lost',
        players: [person, { ...person, person: 'engine', bot: true }],
      },
      withTakebacks
        ? ({ id: 'friend', outcome: 'won', matched: false, rewound } as const)
        : ({
            id: 'second',
            outcome: 'won',
            matched: true,
            ratingChange: 4,
          } as const),
      {
        id: 'device',
        outcome: 'lost',
        players: [{ ...person, local: true }],
        ratingChange: 0,
      },
      { id: 'level', outcome: 'draw', matched: true, ratingChange: 0 },
      { id: 'casual', outcome: 'lost', matched: true, ratingChange: null },
    ] as const
  ).map((game, index) => ({
    players: [person],
    label: game.id,
    endedAt: new Date(Date.UTC(2026, 4, 28 - index)).toISOString(),
    notation: game.outcome === 'won' ? ['d4'] : ['e4', 'e5'],
    ...game,
  }));
  const controls = createHistoryControls();
  renderWithI18n(() => (
    <ClockProvider clock={clock.clock} timers={clock.timers}>
      <TaskContext scope="content" viewport={{ width: 320, height: 568 }}>
        <GameHistoryScreenView
          controls={controls}
          records={records}
          loading={false}
          statistics={{ wins: 2, draws: 1, losses: 3 }}
          onSelect={(id, ply) => opened.push(`${id}@${ply ?? ''}`)}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return opened;
}

function click(label: string) {
  fireEvent.click(screen.getByText(label));
  flush();
}

function search(value: string) {
  fireEvent.input(screen.getByLabelText('Search game history'), {
    target: { value },
  });
  flush();
}

test('rated form counts zero change and joins wins separated by a bot game', () => {
  mountArchive();
  click('Compare results');
  click('Form');
  expect(screen.queryByText('Longest winning run')).toBeNull();
  click('Rated');
  click('Longest winning run');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(2);
  click('All groups');
  click('Latest games');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(3);
  search('e5');
  expect(screen.getByTestId('game-history-record').textContent).toContain(
    'level'
  );
});

test('changing game type keeps the searched move and clearing both restores every game', () => {
  const opened = mountArchive();
  search('e5');
  for (const type of ['Rated', 'With bots', 'On this device']) {
    click(type);
    fireEvent.click(screen.getByTestId('game-history-record'));
  }
  expect(opened).toEqual(['level@2', 'bot@2', 'device@2']);
  click('People only');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(3);
  click('All games');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(4);
  search('');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(6);
});

test('older records without takeback data have no label or takeback filter', () => {
  mountArchive();
  expect(screen.queryByText('With takebacks')).toBeNull();
  for (const row of screen.getAllByTestId('game-history-record'))
    expect(row.textContent).not.toContain('Takeback');
});

test('takebacks combine with result tabs, move search, totals and replay at the matched move', () => {
  const opened = mountArchive(true);
  const rows = () => screen.getAllByTestId('game-history-record');
  const totals = () => screen.getByTestId('game-history-statistics');
  expect(
    rows().filter((row) => row.textContent.includes('Takeback used'))
  ).toHaveLength(2);
  click('With takebacks');
  expect(rows()).toHaveLength(2);
  for (const row of rows()) expect(row.textContent).toContain('Takeback used');
  expect(totals()).toHaveAttribute('data-wins', '1');
  expect(totals()).toHaveAttribute('data-losses', '1');
  expect(totals()).toHaveAttribute('data-draws', '0');
  fireEvent.click(screen.getByRole('tab', { name: 'Lost' }));
  flush();
  expect(screen.getByTestId('game-history-record').textContent).toContain(
    'bot'
  );
  expect(totals()).toHaveAttribute('data-wins', '1');
  search('e5');
  expect(totals()).toHaveAttribute('data-wins', '0');
  fireEvent.click(screen.getByTestId('game-history-record'));
  expect(opened).toEqual(['bot@2']);
  click('All games');
  expect(rows()).toHaveLength(3);
  fireEvent.click(screen.getByRole('tab', { name: 'All' }));
  flush();
  search('');
  expect(rows()).toHaveLength(6);
  expect(totals()).toHaveAttribute('data-wins', '2');
});
