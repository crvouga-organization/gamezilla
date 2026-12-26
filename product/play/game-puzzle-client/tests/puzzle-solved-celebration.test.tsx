import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import {
  PuzzlePackStageScreenView,
  type PuzzlePackStageScreenViewProps,
} from '@product/game-puzzle-client/puzzle-pack-stage-screen-view';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import { mergeProps } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { attemptView } from './puzzle-fixture-views';
import { StageProviders } from './puzzle-practice/puzzle-feed/puzzle-feed-stage-providers';

afterEach(cleanup);

function mount(
  overrides: Partial<PuzzlePackStageScreenViewProps>,
  time = createHarnessClock()
): void {
  const initialState: PuzzlePackStageScreenViewProps = {
    status: 'ready',
    place: { screen: 'attempt' },
    onOpen: () => undefined,
    attempt: {
      id: 'attempt-1',
      sourceId: 'revision-1',
      packRevisionId: null,
      title: 'Two crates',
      difficulty: 'Easy',
      description: 'Push each crate onto a goal.',
    },
    playtest: false,
    saving: false,
    changeError: null,
    complete: false,
    rulesChanged: false,
    unopenable: false,
    get player() {
      return <Observation testId="player">board</Observation>;
    },
    get controls() {
      return <Observation testId="controls">Undo Redo Restart</Observation>;
    },
    get replay() {
      return <Observation testId="replay">Play again</Observation>;
    },
    figures: [{ key: 'moves', label: 'Moves', value: '12' }],
    onRetryChange: () => undefined,
    onReturnToLibrary: () => undefined,
  };
  const state = mergeProps(initialState, overrides);
  renderWithI18n(() => (
    <StageProviders time={time} viewport={{ width: 390, height: 844 }}>
      {attemptView(state)}
    </StageProviders>
  ));
}

test('an unsolved puzzle shows no celebration', () => {
  mount({});
  expect(screen.queryByTestId('puzzle-solved')).toBeNull();
  expect(screen.queryByTestId('replay')).toBeNull();
});

test('solving celebrates in the result dialog with replay and the next action', () => {
  mount({ complete: true });
  expect(
    screen.getByTestId('player').closest('[data-puzzle-flash]')
  ).toBeNull();
  const dialog = screen.getByRole('dialog', { name: 'Puzzle solved' });
  expect(within(dialog).getByTestId('puzzle-solved-title').textContent).toBe(
    'Puzzle solved!'
  );
  const solved = within(dialog).getByTestId('puzzle-solved');
  expect(solved.textContent).not.toContain('Moves 12');
  expect(solved.textContent).not.toMatch(/\bSolved\b/);
  expect(within(dialog).getByTestId('content-open-progress').textContent).toBe(
    'What next'
  );
  expect(within(dialog).getByTestId('replay')).toBeDefined();
  expect(screen.getByTestId('player')).toBeDefined();
  const controls = document.querySelector<HTMLElement>(
    '[data-game-slot="controls"]'
  );
  expect(controls).not.toBeNull();
  expect(controls).toHaveAttribute('inert');
  expect(controls).toHaveAttribute('aria-hidden', 'true');
  if (controls !== null) {
    expect(within(controls).getByTestId('controls')).toBeDefined();
    expect(
      within(controls).getByTestId('content-open-progress').textContent
    ).toBe('What next');
  }
});

// regression: puzzle-controls-dismiss-celebration
test('a repeated tap over the scrim keeps the solved puzzle dialog visible', () => {
  mount({ complete: true });
  const scrim = document.querySelector<HTMLElement>(
    '[data-component="ModalScrim"]'
  );
  if (!scrim) throw new Error('Missing puzzle modal scrim');
  fireEvent.click(scrim);
  expect(screen.getByTestId('puzzle-solved-title')).toBeVisible();
});

test('dismissing the celebration shows the whole board and keeps the commands', () => {
  mount({ complete: true });
  fireEvent.click(screen.getByTestId('game-result-close'));
  expect(screen.queryByTestId('puzzle-solved')).toBeNull();
  expect(screen.getByTestId('controls')).toBeDefined();
  expect(screen.getByTestId('content-open-progress')).toBeDefined();
});

test('a saved change that failed is raised as an alert, not placed in the stage', () => {
  mount({ changeError: 'The change was not saved.' });
  const alert = screen.getByText('Your change was not saved');
  expect(alert.closest('[data-component="GameSessionNotices"]')).not.toBe(null);
  expect(
    screen
      .getByTestId('player')
      .closest('[data-component="GameSessionNotices"]')
  ).toBe(null);
});

// regression: puzzle-retry-alert-outside-story-canvas
test('the retry for a change that was not saved is in the alerts, outside the stage, and asks to save again', () => {
  let retried = 0;
  const view = renderWithI18n(() => (
    <StageProviders viewport={{ width: 390, height: 844 }}>
      <PuzzlePackStageScreenView
        status="ready"
        place={{ screen: 'attempt' }}
        onOpen={() => undefined}
        attempt={{
          id: 'attempt-1',
          sourceId: 'revision-1',
          packRevisionId: null,
          title: 'Two crates',
          difficulty: 'Easy',
          description: 'Push each crate onto a goal.',
        }}
        playtest={false}
        saving={false}
        changeError="The change was not saved."
        complete={false}
        rulesChanged={false}
        unopenable={false}
        player={<Observation testId="player">board</Observation>}
        controls={
          <Observation testId="controls">Undo Redo Restart</Observation>
        }
        onRetryChange={() => {
          retried += 1;
        }}
        onReturnToLibrary={() => undefined}
      />
    </StageProviders>
  ));
  const retry = screen.getByTestId('content-retry-position');
  expect(view.container.contains(retry)).toBe(false);
  expect(retry.closest('[data-component="GameSessionNotices"]')).not.toBe(null);
  fireEvent.click(retry);
  expect(retried).toBe(1);
});

test('a new solve leaves the final board visible before awarding stars', () => {
  const time = createHarnessClock();
  const [complete, setComplete] = createSignal(false);
  mount(
    {
      get complete() {
        return complete();
      },
      hintsUsed: 1,
    },
    time
  );
  const player = screen.getByTestId('player');
  expect(player.closest('[data-puzzle-flash]')).toBeNull();
  setComplete(true);
  flush();
  expect(player.closest('[data-puzzle-flash]')).not.toBeNull();
  time.clock.advance(599);
  flush();
  expect(screen.queryByTestId('puzzle-solved')).toBeNull();
  expect(screen.getByTestId('player')).toBe(player);
  time.clock.advance(1);
  flush();
  expect(screen.getByTestId('puzzle-solved')).toBeVisible();
  expect(player.closest('[data-puzzle-flash]')).toBeNull();
  const stars = screen.getByRole('img', { name: '2 of 3 stars' });
  expect(stars.querySelectorAll('[data-earned="true"]')).toHaveLength(2);
  expect(stars.querySelectorAll('[data-earned="false"]')).toHaveLength(1);
});

test('a private playtest earns no stars', () => {
  mount({ complete: true, playtest: true });
  expect(screen.getByTestId('puzzle-solved')).toBeVisible();
  expect(screen.queryByRole('img', { name: /of 3 stars/ })).toBeNull();
});

test('solving with excessive moves without hints awards 1 star and names the optimal move target', () => {
  mount({
    complete: true,
    hintsUsed: 0,
    moveTarget: { moves: 36, optimalMoves: 16 },
  });
  const stars = screen.getByRole('img', { name: '1 of 3 stars' });
  expect(stars.querySelectorAll('[data-earned="true"]')).toHaveLength(1);
  expect(screen.getByTestId('puzzle-solved').textContent).toContain(
    'Solved in 36 moves. Solve in 16 moves or fewer for three stars.'
  );
});

test('solving slightly over optimal moves awards 2 stars and solving optimally awards 3 stars', () => {
  mount({
    complete: true,
    hintsUsed: 0,
    moveTarget: { moves: 18, optimalMoves: 16 },
  });
  expect(screen.getByRole('img', { name: '2 of 3 stars' })).toBeVisible();
  cleanup();

  mount({
    complete: true,
    hintsUsed: 0,
    moveTarget: { moves: 16, optimalMoves: 16 },
  });
  expect(screen.getByRole('img', { name: '3 of 3 stars' })).toBeVisible();
  expect(screen.getByTestId('puzzle-solved').textContent).toContain(
    "Three stars! It can't be done in fewer moves."
  );
});

test('a result compares the solve with the best and calls only the proven least perfect', () => {
  const figures = () => screen.getByTestId('puzzle-scorecard').textContent;
  mount({
    complete: true,
    hintsUsed: 0,
    moveTarget: { moves: 18, optimalMoves: 16 },
    scorecard: {
      moves: { now: 18, best: 17 },
      time: { now: 72_000, best: 65_000 },
      leastMoves: 16,
    },
  });
  expect(screen.getByTestId('puzzle-solved-title').textContent).toBe(
    'Puzzle solved!'
  );
  for (const text of ['18', 'Your best 17', '1:12', 'Your best 1:05', '16'])
    expect(figures()).toContain(text);
  cleanup();

  mount({
    complete: true,
    hintsUsed: 0,
    moveTarget: { moves: 16, optimalMoves: 16 },
    scorecard: {
      moves: { now: 16, best: null },
      time: { now: null, best: null },
      leastMoves: 16,
    },
  });
  expect(screen.getByTestId('puzzle-solved-title').textContent).toBe(
    'Perfect!'
  );
  expect(figures()).toContain('Your best –');
  cleanup();

  mount({
    complete: true,
    hintsUsed: 1,
    moveTarget: { moves: 16, optimalMoves: 16 },
  });
  expect(screen.getByTestId('puzzle-solved-title').textContent).toBe(
    'Puzzle solved!'
  );
  cleanup();

  mount({
    complete: true,
    hintsUsed: 0,
    scorecard: { time: { now: 72_000, best: 65_000 } },
  });
  expect(figures()).not.toContain('Best possible');
});

test('a daily puzzle says its number and run, and shares once the day has a result', () => {
  const shared: string[] = [];
  mount({
    complete: true,
    daily: { line: 'Daily puzzle No. 22', onShare: undefined },
  });
  expect(screen.getByTestId('puzzle-solved-share')).toBeDisabled();
  cleanup();
  mount({
    complete: true,
    daily: {
      line: 'Daily puzzle No. 22 · 5 days in a row',
      onShare: () => shared.push('result'),
    },
  });
  expect(screen.getByTestId('puzzle-solved-daily').textContent).toBe(
    'Daily puzzle No. 22 · 5 days in a row'
  );
  fireEvent.click(screen.getByTestId('puzzle-solved-share'));
  expect(shared).toEqual(['result']);
});

test('progress view explains optimal move targets before and after solving', () => {
  mount({
    place: { screen: 'progress' },
    complete: false,
    hintsUsed: 0,
    moveTarget: { moves: 0, optimalMoves: 16 },
  });
  expect(screen.getByTestId('content-attempt-progress').textContent).toContain(
    'Solve in 16 moves or fewer without hints for three stars, or within 20 moves for two.'
  );
  cleanup();

  mount({
    place: { screen: 'progress' },
    complete: true,
    hintsUsed: 0,
    moveTarget: { moves: 36, optimalMoves: 16 },
  });
  expect(screen.getByRole('img', { name: '1 of 3 stars' })).toBeVisible();
  expect(screen.getByTestId('content-attempt-progress').textContent).toContain(
    'Replay in 16 moves or fewer to earn three stars.'
  );
});
