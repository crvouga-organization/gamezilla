import { afterEach, expect, test } from 'bun:test';
import type { PuzzleFeedConfig } from '@product/game-puzzle-shared/feed-config';
import { DEFAULT_PUZZLE_FEED_CONFIG } from '@product/game-puzzle-shared/feed-config';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { FEED, mountSetup, none } from './puzzle-play-view-fixture';

afterEach(cleanup);

const shown = (testId: string): boolean =>
  screen.queryByTestId(testId) !== null;

const start = (): HTMLElement => screen.getByTestId('chess-puzzle-start');

test('ready: Start starts solving, and nothing is on a board until then', () => {
  let started = 0;
  mountSetup({ onStart: () => started++ });
  expect(shown('chess-puzzle-board-frame')).toBe(false);
  fireEvent.click(start());
  expect(started).toBe(1);
});

test('loading: Start waits for a puzzle to be picked', () => {
  mountSetup({ stage: 'loading' });
  expect(start().hasAttribute('disabled')).toBe(true);
});

test('an empty rated feed explains the first download', () => {
  mountSetup({ stage: 'offline' });
  expect(screen.getByTestId('chess-puzzle-offline').textContent).toContain(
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
      fireEvent.click(screen.getByTestId('chess-puzzle-cancel-start'));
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
  expect(shown('chess-puzzle-limit')).toBe(false);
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
  fireEvent.click(screen.getByTestId('chess-puzzle-empty-pool-action'));
  expect(widened).toBe(1);
  expect(shown('chess-puzzle-empty-pool-no-failed')).toBe(false);
});

test('empty with nothing failed: says why, in its own words', () => {
  mountSetup({
    stage: 'empty',
    feed: {
      ...FEED,
      config: { ...DEFAULT_PUZZLE_FEED_CONFIG, historyFilter: 'failed' },
    },
  });
  expect(shown('chess-puzzle-empty-pool-no-failed')).toBe(true);
});

test('waiting: a watcher waits for the host and has nothing to set', () => {
  mountSetup({ stage: 'waiting' });
  expect(shown('chess-puzzle-waiting-for-host')).toBe(true);
  expect(shown('chess-puzzle-start')).toBe(false);
  expect(shown('chess-puzzle-feed-pool')).toBe(false);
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
  expect(screen.getByTestId('chess-puzzle-feed-pool').textContent).toBe(
    '12 matching · 40 local puzzles'
  );
  expect(screen.getByTestId('chess-puzzle-feed-target').textContent).toBe(
    'Target rating: 1500'
  );
  fireEvent.click(screen.getByTestId('chess-puzzle-feed-offset-increase'));
  fireEvent.click(screen.getByTestId('puzzle-rating'));
  fireEvent.click(screen.getByTestId('chess-puzzle-feed-mode-custom'));
  fireEvent.click(screen.getByTestId('puzzle-history'));
  fireEvent.click(screen.getByTestId('chess-puzzle-feed-history-seen'));
  expect(shown('chess-puzzle-feed-theme-pin')).toBe(false);
  fireEvent.click(screen.getByTestId('puzzle-more-settings'));
  fireEvent.click(screen.getByTestId('puzzle-theme-settings'));
  fireEvent.click(screen.getByTestId('chess-puzzle-feed-theme-pin'));
  fireEvent.click(screen.getByTestId('puzzle-theme-settings-close'));
  fireEvent.click(screen.getByTestId('puzzle-advance'));
  fireEvent.click(
    screen.getByTestId('chess-puzzle-feed-auto-advance-immediate')
  );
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
        dataSet: { testid: 'chess-puzzle-feed-locked' },
      },
    },
  });
  expect(
    screen.getByTestId('chess-puzzle-feed-locked-action').textContent
  ).toBe('Sign in');
  expect(screen.getByTestId('chess-puzzle-feed-target').textContent).toContain(
    '1575'
  );
  expect(shown('chess-puzzle-feed-mode-custom')).toBe(false);
  expect(shown('chess-puzzle-feed-offset-increase')).toBe(false);
  expect(shown('chess-puzzle-feed-pool')).toBe(false);
  expect(shown('chess-puzzle-start')).toBe(true);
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
  const target = screen.getByTestId('chess-puzzle-feed-target');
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
