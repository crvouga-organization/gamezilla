import { afterEach, expect, test } from 'bun:test';
import type { CompanionReview } from '@libs/game-session-client-ts/companion-review-view';
import { GameReplayScreenView } from '@libs/game-session-client-ts/game-replay-screen-view';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, untrack } from 'solid-js';
import { mountFrame } from './frame-fixture';
import { over } from './frame-place-fixture';

afterEach(cleanup);

const pending: CompanionReview = {
  id: 'fixture',
  total: 2,
  verdicts: [],
  sides: [
    { side: 'white', name: 'Alice', you: true },
    { side: 'black', name: 'Bot', you: false },
  ],
  summary: { message: 'Reading the game', mood: 'calm' },
  pointed: null,
  onPoint: () => undefined,
};

function retryAnalysis() {
  expect(
    screen.getByText('Analysis failed. You can still replay the game.')
  ).toBeVisible();
  const retry = screen.getByTestId('companion-review-retry');
  expect(screen.getByRole('button', { name: 'Retry analysis' })).toBe(retry);
  fireEvent.click(retry);
  flush();
  expect(screen.queryByTestId('companion-review-retry')).toBeNull();
}

test('a failed report leaves replay playable and one retry restores analysis at the current move', () => {
  const time = createHarnessClock();
  const [ply, seek] = createSignal(0);
  const [review, setReview] = createSignal<CompanionReview | null>(pending);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="task" viewport={{ width: 375, height: 667 }}>
        <GameReplayScreenView
          review={review()}
          players={[]}
          outcome={null}
          endedAt={null}
          ply={ply()}
          moves={[{ label: 'A' }, { label: 'B' }]}
          moveHeading=""
          position={`fixture:${ply()}`}
          board={null}
          onSeek={seek}
          onBack={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  expect(screen.getByTestId('companion-review-report')).toBeDefined();
  setReview({ ...pending, retry: () => setReview(null) });
  flush();
  expect(screen.queryByTestId('companion-review-report')).toBeNull();
  expect(screen.queryByTestId('evaluation-graph-seek')).toBeNull();
  expect(screen.queryByTestId('companion-review-best')).toBeNull();
  expect(screen.queryByText('Reading the game')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Play replay' }));
  flush();
  time.clock.advance(1200);
  flush();
  expect(untrack(ply)).toBe(1);
  retryAnalysis();
  expect(untrack(review)).toBeNull();
  setReview(pending);
  flush();
  expect(untrack(ply)).toBe(1);
  expect(screen.getByTestId('companion-review-best')).toBeDefined();
  expect(screen.queryByTestId('companion-review-report')).toBeNull();
  expect(screen.getByTestId('evaluation-graph-seek')).toBeDefined();
  fireEvent.click(screen.getByTestId('companion-review-open'));
  flush();
  expect(screen.getByTestId('companion-review-report')).toBeDefined();
  expect(untrack(ply)).toBe(1);
});

test('a bot result preserves the outcome and offers retry instead of a stale summary', () => {
  const [failed, setFailed] = createSignal(true);
  untrack(() =>
    mountFrame(
      () => ({
        ...over(),
        companionReview: failed()
          ? { ...pending, retry: () => setFailed(false) }
          : null,
      }),
      390,
      'vs-bot'
    )
  );
  expect(screen.queryByText('Reading the game')).toBeNull();
  retryAnalysis();
  expect(untrack(failed)).toBe(false);
  expect(screen.getByTestId('game-session-result-headline')).toHaveTextContent(
    'You lost'
  );
});

test('an ordinary history replay opens the report at the last move', () => {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="task" viewport={{ width: 375, height: 667 }}>
        <GameReplayScreenView
          review={pending}
          players={[]}
          outcome={null}
          endedAt={null}
          ply={2}
          moves={[{ label: 'A' }, { label: 'B' }]}
          moveHeading=""
          position={`fixture:${pending.total}`}
          board={null}
          onSeek={() => undefined}
          onBack={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  expect(screen.getByTestId('companion-review-report')).toBeDefined();
});
