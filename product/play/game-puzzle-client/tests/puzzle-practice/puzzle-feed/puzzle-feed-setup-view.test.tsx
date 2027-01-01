import { afterEach, expect, test } from 'bun:test';
import type { PuzzleFeedConfig } from '@product/game-puzzle-shared/puzzle-feed-config';
import { DEFAULT_PUZZLE_FEED_CONFIG } from '@product/game-puzzle-shared/puzzle-feed-config';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { FEED, mountSetup, none } from './puzzle-feed-play-view-fixture';

afterEach(cleanup);

const shown = (testId: string): boolean =>
  screen.queryByTestId(testId) !== null;

const start = (): HTMLElement => screen.getByTestId('puzzle-feed-start');

test('ready: Start starts solving, and nothing is on a board until then', () => {
  let started = 0;
  mountSetup({ onStart: () => started++ });
  expect(screen.getByRole('heading', { name: 'Puzzle Feed' })).toBeVisible();
  expect(shown('puzzle-feed-board-frame')).toBe(false);
  fireEvent.click(start());
  expect(started).toBe(1);
});

test('loading: Start waits for a puzzle to be picked', () => {
  mountSetup({ stage: 'loading' });
  expect(start().hasAttribute('disabled')).toBe(true);
});

// regression: health-4043-puzzle-setup-grows-with-the-allowance
test('the line for the rated puzzles left today has its room before the number is known', () => {
  const [allowanceLabel, setAllowanceLabel] = createSignal('');
  mountSetup({
    get allowanceLabel() {
      return allowanceLabel();
    },
  });
  const line = screen.getByTestId('puzzle-feed-remaining-today');
  expect(line.textContent).toBe('');
  expect(line.classList.contains('holdsLines1')).toBe(true);

  setAllowanceLabel('5 rated puzzles remaining today');
  flush();
  expect(screen.getByTestId('puzzle-feed-remaining-today')).toBe(line);
  expect(line.textContent).toBe('5 rated puzzles remaining today');
});

test('an empty rated feed explains the first download', () => {
  mountSetup({ stage: 'offline' });
  expect(screen.getByTestId('puzzle-feed-offline').textContent).toContain(
    'No saved puzzles in this feed'
  );
});

for (const choice of ['wait', 'cancel', 'leave alone'] as const) {
  test(`an empty offline feed reconnects after choosing to ${choice}`, () => {
    const [stage, update] = createSignal<
      'offline' | 'waiting' | 'loading' | 'ready'
    >('offline');
    let starts = 0;
    mountSetup({
      get stage() {
        return stage();
      },
      onStart: () => starts++,
    });
    if (choice !== 'leave alone') fireEvent.click(start());
    if (choice === 'cancel')
      fireEvent.click(screen.getByTestId('puzzle-feed-cancel-start'));
    for (const phase of [
      'waiting',
      'loading',
      'ready',
      'loading',
      'ready',
    ] as const) {
      update(phase);
      flush();
    }
    expect(starts).toBe(choice === 'wait' ? 1 : 0);
  });
}

test('limited: Solve stays clickable without an inline limit banner', () => {
  let started = 0;
  mountSetup({
    stage: 'limited',
    onStart: () => started++,
  });
  expect(shown('puzzle-feed-limit')).toBe(false);
  expect(start().hasAttribute('disabled')).toBe(false);
  fireEvent.click(start());
  expect(started).toBe(1);
});

test('empty with filters: including played puzzles widens the feed', () => {
  let widened = 0;
  mountSetup({
    stage: 'empty',
    feed: {
      ...FEED,
      config: { ...DEFAULT_PUZZLE_FEED_CONFIG, themes: ['pin'] },
    },
    onIncludeAllPuzzles: () => widened++,
  });
  fireEvent.click(screen.getByTestId('puzzle-feed-empty-pool-action'));
  expect(widened).toBe(1);
  expect(shown('puzzle-feed-empty-pool-no-failed')).toBe(false);
});

test('empty with nothing failed: says why, in its own words', () => {
  mountSetup({
    stage: 'empty',
    feed: {
      ...FEED,
      config: { ...DEFAULT_PUZZLE_FEED_CONFIG, historyFilter: 'failed' },
    },
  });
  expect(shown('puzzle-feed-empty-pool-no-failed')).toBe(true);
});

test('find an opening by its words and clear a miss without changing selected themes', () => {
  const opening = 'tag:Queens_Pawn_Game';
  const patches: Partial<PuzzleFeedConfig>[] = [];
  mountSetup({
    feed: {
      ...FEED,
      config: { ...FEED.config, themes: ['fork'] },
      themes: {
        choices: ['fork', opening],
        label: (key) =>
          key === opening ? 'Opening · Queen’s Pawn Game' : 'Fork',
      },
      onChange: (patch) => patches.push(patch),
    },
  });
  fireEvent.click(screen.getByTestId('puzzle-more-settings'));
  fireEvent.click(screen.getByTestId('puzzle-theme-settings'));
  const field = screen.getByRole('searchbox');
  const search = (value: string) => {
    fireEvent.input(field, { target: { value } });
    flush();
  };
  search('pawn  QUEENS');
  expect(shown('puzzle-feed-theme-fork')).toBe(false);
  expect(shown('puzzle-feed-theme-' + opening)).toBe(true);
  search('missing');
  expect(screen.getByText('No matching themes')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  flush();
  expect(field).toHaveValue('');
  expect(shown('puzzle-feed-theme-fork')).toBe(true);
  expect(patches).toEqual([]);
  search("queen's pawn");
  fireEvent.click(screen.getByTestId('puzzle-feed-theme-' + opening));
  expect(patches).toEqual([{ themes: ['fork', opening] }]);
});

test('waiting: a watcher waits for the host and has nothing to set', () => {
  mountSetup({ stage: 'waiting' });
  expect(shown('puzzle-feed-waiting-for-host')).toBe(true);
  expect(shown('puzzle-feed-start')).toBe(false);
  expect(shown('puzzle-feed-pool')).toBe(false);
});

// regression: puzzle-feed-settings-unlabelled
test('common choices are inline and themes open on demand', () => {
  const patches: Partial<PuzzleFeedConfig>[] = [];
  mountSetup({
    feed: {
      ...FEED,
      config: { ...DEFAULT_PUZZLE_FEED_CONFIG, themes: ['mate'] },
      onChange: (patch) => patches.push(patch),
    },
  });
  expect(screen.getByTestId('puzzle-feed-pool').textContent).toBe(
    '12 matching · 40 local puzzles'
  );
  expect(screen.getByTestId('puzzle-feed-target').textContent).toBe(
    'Target rating: 1500'
  );
  fireEvent.click(screen.getByTestId('puzzle-feed-offset-increase'));
  fireEvent.click(screen.getByTestId('puzzle-rating'));
  fireEvent.click(screen.getByTestId('puzzle-feed-mode-custom'));
  fireEvent.click(screen.getByTestId('puzzle-history'));
  fireEvent.click(screen.getByTestId('puzzle-feed-history-seen'));
  expect(shown('puzzle-feed-theme-pin')).toBe(false);
  fireEvent.click(screen.getByTestId('puzzle-more-settings'));
  fireEvent.click(screen.getByTestId('puzzle-theme-settings'));
  fireEvent.click(screen.getByTestId('puzzle-feed-theme-pin'));
  fireEvent.click(screen.getByTestId('puzzle-theme-settings-close'));
  fireEvent.click(screen.getByTestId('puzzle-advance'));
  fireEvent.click(screen.getByTestId('puzzle-feed-auto-advance-immediate'));
  expect(patches).toEqual([
    { autoOffset: 50 },
    { mode: 'custom' },
    { historyFilter: 'seen' },
    { themes: ['mate', 'pin'] },
    { autoAdvance: 'immediate' },
  ]);
});

test('a guest sees the feed target and sign-in invitation without editing controls', () => {
  mountSetup({
    feed: {
      ...FEED,
      status: 'locked',
      target: 1575,
      denial: {
        subject: 'search',
        title: 'Sign in to customize your feed',
        action: { label: 'Sign in', onPress: none },
        dataSet: { testid: 'puzzle-feed-locked' },
      },
    },
  });
  expect(screen.getByTestId('puzzle-feed-locked-action').textContent).toBe(
    'Sign in'
  );
  expect(screen.getByTestId('puzzle-feed-target').textContent).toContain(
    '1575'
  );
  expect(shown('puzzle-feed-mode-custom')).toBe(false);
  expect(shown('puzzle-feed-offset-increase')).toBe(false);
  expect(shown('puzzle-feed-pool')).toBe(false);
  expect(shown('puzzle-feed-start')).toBe(true);
});

test('automatic offsets show the sign and announce the resulting target', () => {
  mountSetup({
    feed: {
      ...FEED,
      profileRating: 0,
      config: { ...FEED.config, autoOffset: 50 },
      target: 1550,
    },
  });
  expect(screen.getByTestId('puzzle-rating').textContent).toContain(
    'Automatic (1500)'
  );
  const offset = screen.getByRole('spinbutton', { name: 'Rating offset' });
  expect(offset.textContent).toBe('+50');
  expect(offset.getAttribute('aria-valuenow')).toBe('50');
  const target = screen.getByTestId('puzzle-feed-target');
  expect(target.getAttribute('aria-live')).toBe('polite');
  expect(target.textContent).toBe('Target rating: 1550');
});

test('a fixed target steps down by 50 and stops at the upper limit', () => {
  const patches: Partial<PuzzleFeedConfig>[] = [];
  mountSetup({
    feed: {
      ...FEED,
      config: { ...FEED.config, mode: 'custom', customRating: 3000 },
      target: 3000,
      onChange: (patch) => patches.push(patch),
    },
  });
  const target = screen.getByRole('spinbutton', {
    name: 'Fixed target rating',
  });
  expect(target.textContent).toBe('3000');
  expect(
    screen
      .getByRole('button', { name: 'Increase Fixed target rating' })
      .hasAttribute('disabled')
  ).toBe(true);
  fireEvent.keyDown(target, { key: 'ArrowDown' });
  expect(patches).toEqual([{ customRating: 2950 }]);
});
