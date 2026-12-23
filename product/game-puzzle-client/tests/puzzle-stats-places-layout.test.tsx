import { afterEach, expect, test } from 'bun:test';
import type { PuzzleStatsPlace } from '@product/game-puzzle-client/puzzle-stats-places';
import {
  PuzzleStatsScreenView,
  type PuzzleStatsScreenViewProps,
} from '@product/game-puzzle-client/puzzle-stats-screen-view';
import type { PuzzleGameLogEntry } from '@product/game-puzzle-shared/stats';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { mergeProps } from '@solidjs/web';

afterEach(cleanup);

const none = (): void => undefined;

const LOG: readonly PuzzleGameLogEntry[] = [
  {
    puzzleId: 'chess:b',
    puzzleRating: 1474,
    outcome: 'failed',
    ratingBefore: 1512,
    ratingAfter: 1500,
    delta: -12,
    rated: true,
    at: '2023-11-14T21:00:00.000Z',
  },
  {
    puzzleId: 'chess:a',
    puzzleRating: 1437,
    outcome: 'solved',
    ratingBefore: 1500,
    ratingAfter: 1512,
    delta: 12,
    rated: true,
    at: '2023-11-14T20:00:00.000Z',
  },
];

const VIEW: PuzzleStatsScreenViewProps = {
  stage: 'ready',
  place: { screen: 'summary' },
  onOpen: none,
  stats: {
    currentRating: 1500,
    ratingDeviation: 120,
    provisional: true,
    totalPlayed: 2,
    totalSolved: 1,
    accuracy: 50,
    currentStreak: 0,
    bestStreak: 1,
    ratingSeries: [1500, 1512, 1500],
  },
  gameLog: LOG,
  onSelectEntry: none,
};

const STILL = {
  clock: { now: () => Date.parse('2023-11-14T22:00:00.000Z') },
  timers: {
    setTimeout: () => 0,
    clearTimeout: none,
    setInterval: () => 0,
    clearInterval: none,
  },
};

function mount(
  place: PuzzleStatsPlace,
  overrides: Partial<PuzzleStatsScreenViewProps> = {}
): void {
  const state = mergeProps(VIEW, overrides);
  renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <PuzzleStatsScreenView
          stage={state.stage}
          onOpen={state.onOpen}
          stats={state.stats}
          saved={state.saved}
          queue={state.queue}
          practiced={state.practiced}
          gameLog={state.gameLog}
          onSelectEntry={state.onSelectEntry}
          titled={state.titled}
          nested={state.nested}
          place={place}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

const shown = (testId: string): boolean =>
  screen.queryByTestId(testId) !== null;

test('summary: the rating, played, solved and accuracy together, and the rows onward', () => {
  const opened: string[] = [];
  mount(
    { screen: 'summary' },
    { onOpen: (place) => opened.push(place.screen) }
  );
  expect(screen.getByTestId('chess-stats-elo').textContent).toBe('1500?');
  expect(screen.getByTestId('chess-stats-played').textContent).toBe('2');
  expect(screen.getByTestId('chess-stats-solved').textContent).toBe('1');
  expect(screen.getByTestId('chess-stats-accuracy').textContent).toBe('50%');
  expect(screen.getByTestId('chess-stats-rated-count').textContent).toBe(
    '2 rated'
  );
  const latest = screen.getByTestId('chess-stats-latest');
  expect(latest.textContent).toBe('Failed · Puzzle\u00a0rating\u00a01474');
  expect(latest.getAttribute('data-puzzle')).toBe('chess:b');
  expect(shown('chess-stats-rating-history-0')).toBe(false);
  expect(shown('chess-game-log-row-chess:a')).toBe(false);
  fireEvent.click(screen.getByTestId('chess-stats-open-trend'));
  fireEvent.click(screen.getByTestId('chess-stats-open-log'));
  expect(opened).toEqual(['trend', 'log']);
});

test('summary, with nothing played: the log row says so', () => {
  mount({ screen: 'summary' }, { gameLog: [] });
  expect(screen.getByTestId('chess-stats-log-empty').textContent).toBe(
    'None yet'
  );
  expect(shown('chess-stats-latest')).toBe(false);
});

test('summary, with nothing played: says what starts the record', () => {
  mount(
    { screen: 'summary' },
    { gameLog: [], stats: { ...VIEW.stats, totalPlayed: 0, totalSolved: 0 } }
  );
  expect(screen.getByTestId('chess-stats-first-run').textContent).toContain(
    'Solve your first rated puzzle'
  );
  expect(screen.getByTestId('chess-stats-played').textContent).toBe('0');
});

test('summary, once a puzzle is played: no first-run note, and the running streak reads before the record', () => {
  mount({ screen: 'summary' });
  expect(shown('chess-stats-first-run')).toBe(false);
  const current = screen.getByText('Streak');
  const best = screen.getByText('Best 1');
  expect(
    current.compareDocumentPosition(best) & Node.DOCUMENT_POSITION_FOLLOWING
  ).not.toBe(0);
  expect(screen.getByText('Provisional puzzle rating')).toBeVisible();
});

test('summary, while the history is unknown: one activity indicator and no figure', () => {
  mount({ screen: 'summary' }, { stage: 'loading', gameLog: [] });
  expect(shown('chess-stats-elo')).toBe(false);
  expect(shown('chess-stats-open-log')).toBe(false);
  expect(document.querySelector('[data-component="LoadingState"]')).not.toBe(
    null
  );
});

test('trend: the rating after each rated puzzle, oldest first', () => {
  mount({ screen: 'trend' });
  expect(screen.getByTestId('chess-stats-rating-history-0').textContent).toBe(
    '1512'
  );
  expect(screen.getByTestId('chess-stats-rating-history-1').textContent).toBe(
    '1500'
  );
  expect(shown('chess-stats-elo')).toBe(false);
  expect(shown('chess-game-log-row-chess:a')).toBe(false);
});

test('trend, with nothing rated: says so instead of an empty chart', () => {
  mount({ screen: 'trend' }, { gameLog: [] });
  expect(shown('chess-stats-trend-empty')).toBe(true);
  expect(shown('chess-stats-sparkline')).toBe(false);
});

test('log: every puzzle played, and a row asks for its review', () => {
  const picked: string[] = [];
  mount(
    { screen: 'log' },
    { onSelectEntry: (entry) => picked.push(entry.puzzleId) }
  );
  expect(
    screen.getByTestId('chess-game-log-row-chess:a-title').textContent
  ).toBe('Solved · Puzzle\u00a0rating\u00a01437');
  expect(
    screen.getByTestId('chess-game-log-row-chess:b-change').textContent
  ).toBe('-12');
  expect(shown('chess-stats-elo')).toBe(false);
  fireEvent.click(screen.getByTestId('chess-game-log-row-chess:b'));
  expect(picked).toEqual(['chess:b']);
});

test('log, with nothing played: says so, and what fills it', () => {
  mount({ screen: 'log' }, { gameLog: [] });
  expect(shown('chess-game-log-empty')).toBe(true);
});

test('summary opens the list of puzzles to revisit', () => {
  const opened: string[] = [];
  mount(
    { screen: 'summary' },
    { onOpen: (place) => opened.push(place.screen) }
  );
  const row = screen.getByTestId('puzzle-stats-open-revisit');
  expect(row.textContent).toContain('Puzzles to revisit');
  expect(row.textContent).toContain('1');
  fireEvent.click(row);
  expect(opened).toEqual(['revisit']);
});

test('revisit opens the latest missed attempt once and drops later solves', () => {
  const picked: PuzzleGameLogEntry[] = [];
  const latest: PuzzleGameLogEntry = {
    puzzleId: 'checkers:c',
    puzzleRating: 1400,
    outcome: 'abandoned',
    rated: false,
    ratingBefore: 0,
    ratingAfter: 0,
    delta: 0,
    at: '2023-11-14T21:30:00.000Z',
  };
  mount(
    { screen: 'revisit' },
    {
      gameLog: [
        latest,
        ...LOG,
        {
          ...latest,
          puzzleId: 'chess:a',
          outcome: 'failed',
          at: '2023-11-14T19:00:00.000Z',
        },
        { ...latest, outcome: 'failed', at: '2023-11-14T18:00:00.000Z' },
      ],
      onSelectEntry: (entry) => picked.push(entry),
    }
  );
  expect(shown('chess-game-log-row-chess:a')).toBe(false);
  expect(shown('chess-game-log-row-chess:b')).toBe(true);
  fireEvent.click(screen.getByTestId('chess-game-log-row-checkers:c'));
  expect(picked).toEqual([latest]);
});

test('an unrated solve clears the last miss without showing an empty history', () => {
  mount(
    { screen: 'revisit' },
    {
      gameLog: [
        ...LOG.map(
          (entry): PuzzleGameLogEntry => ({
            ...entry,
            rated: false,
            outcome: 'solved',
            at: '2023-11-14T21:30:00.000Z',
          })
        ),
        ...LOG,
      ],
    }
  );
  expect(screen.getByText('No puzzles to revisit')).toBeTruthy();
  expect(shown('chess-game-log-empty')).toBe(false);
});

test('clean practice removes only that miss, leaving history and later misses visible', () => {
  const practiced = new Map([['chess:b', '2023-11-14T21:00:00.000Z']]);
  mount({ screen: 'revisit' }, { practiced });
  expect(screen.getByText('No puzzles to revisit')).toBeTruthy();
  cleanup();
  mount({ screen: 'log' }, { practiced });
  expect(shown('chess-game-log-row-chess:b')).toBe(true);
  cleanup();
  mount(
    { screen: 'revisit' },
    {
      practiced,
      gameLog: LOG.map((entry) => ({
        ...entry,
        at: '2023-11-14T22:00:00.000Z',
      })),
    }
  );
  expect(shown('chess-game-log-row-chess:b')).toBe(true);
});

test('saved puzzles open from stats and include solved and practiced puzzles once', () => {
  const saved = new Map(
    LOG.map((entry) => [
      entry.puzzleId,
      { ...entry, at: '2023-11-12T21:00:00.000Z' },
    ])
  );
  const opened: string[] = [];
  mount(
    { screen: 'summary' },
    { saved, onOpen: (place) => opened.push(place.screen) }
  );
  const row = screen.getByTestId('puzzle-stats-open-saved');
  expect(row.textContent).toContain('2');
  fireEvent.click(row);
  expect(opened).toEqual(['saved']);
  cleanup();
  const picked: string[] = [];
  mount(
    { screen: 'saved' },
    {
      saved,
      practiced: new Map([['chess:b', '2023-11-14T21:00:00.000Z']]),
      gameLog: [
        ...LOG,
        ...LOG.map((entry) => ({ ...entry, at: '2023-11-13T21:00:00.000Z' })),
      ],
      onSelectEntry: (entry) => picked.push(entry.at),
    }
  );
  fireEvent.click(screen.getByTestId('chess-game-log-row-chess:b'));
  fireEvent.click(screen.getByTestId('chess-game-log-row-chess:a'));
  expect(picked).toEqual(LOG.map((entry) => entry.at));
});

test('empty saved list tells the player how to bookmark a puzzle', () => {
  mount({ screen: 'saved' });
  expect(screen.getByText('No saved puzzles')).toBeTruthy();
  expect(screen.getByText(/choose Save puzzle/)).toBeTruthy();
});

test('saved attempts beyond the game log window remain available for review', () => {
  const saved = new Map(LOG.map((entry) => [entry.puzzleId, entry]));
  const picked: PuzzleGameLogEntry[] = [];
  mount(
    { screen: 'saved' },
    { saved, gameLog: [], onSelectEntry: (entry) => picked.push(entry) }
  );
  fireEvent.click(screen.getByTestId('chess-game-log-row-chess:b'));
  expect(picked).toEqual(LOG.slice(0, 1));
  expect(shown('chess-game-log-empty')).toBe(false);
});

test('scheduled misses return when due even outside the recent history', () => {
  const queue = { due: LOG.slice(0, 1), next: null };
  mount({ screen: 'summary' }, { queue, gameLog: [] });
  expect(screen.getByTestId('puzzle-stats-open-revisit').textContent).toContain(
    '1 due'
  );
  cleanup();
  mount({ screen: 'revisit' }, { queue, gameLog: [] });
  expect(shown('chess-game-log-row-chess:b')).toBe(true);
  cleanup();
  mount(
    { screen: 'revisit' },
    { queue: { due: [], next: Date.UTC(2026, 0, 1) }, gameLog: [] }
  );
  expect(screen.getByText(/Next practice on this device/)).toBeTruthy();
});
