import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  UsageScreenView,
  type UsageScreenViewProps,
} from '@product/permissions-client/usage-screen-view';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';

afterEach(cleanup);

const STILL_ROUTER: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function renderUsage(props: Partial<UsageScreenViewProps> = {}) {
  const harness = createHarnessClock();
  const base: UsageScreenViewProps = {
    isLoading: false,
    online: true,
    matchedGames: { remaining: 10, limit: 15 },
    onlineGames: { remaining: 16, limit: 20 },
    puzzlesPlayed: { remaining: 40, limit: 50 },
    ratedPuzzles: { remaining: null, limit: null },
    puzzleHints: { remaining: 11, limit: 15 },
    hostedSpaces: { active: 0, limit: 1 },
    recharge: null,
    canSubscribe: true,
    canSignIn: false,
    onOpenBilling: () => undefined,
    onSignIn: () => undefined,
    ...props,
  };
  return renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        viewport={{ width: 1024, height: 768 }}
        destination={STILL_ROUTER}
      >
        <UsageScreenView
          isLoading={base.isLoading}
          online={base.online}
          matchedGames={base.matchedGames}
          onlineGames={base.onlineGames}
          puzzlesPlayed={base.puzzlesPlayed}
          ratedPuzzles={base.ratedPuzzles}
          puzzleHints={base.puzzleHints}
          hostedSpaces={base.hostedSpaces}
          recharge={base.recharge}
          canSubscribe={base.canSubscribe}
          canSignIn={base.canSignIn}
          onOpenBilling={base.onOpenBilling}
          onSignIn={base.onSignIn}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

test('free user with remaining usage sees all 6 rows, reset note, and Plus plans CTA', () => {
  let openedBilling = 0;
  const screen = renderUsage({
    matchedGames: { remaining: 12, limit: 15 },
    onlineGames: { remaining: 18, limit: 20 },
    puzzlesPlayed: { remaining: 42, limit: 50 },
    ratedPuzzles: { remaining: null, limit: null },
    puzzleHints: { remaining: 13, limit: 15 },
    hostedSpaces: { active: 0, limit: 1 },
    canSubscribe: true,
    onOpenBilling: () => {
      openedBilling += 1;
    },
  });

  expect(screen.getByTestId('usage-matched-games').textContent).toContain(
    '12 / 15'
  );
  expect(screen.getByTestId('usage-online-games').textContent).toContain(
    '18 / 20'
  );
  expect(screen.getByTestId('usage-puzzles-played').textContent).toContain(
    '42 / 50'
  );
  expect(screen.getByTestId('usage-rated-puzzles').textContent).toContain(
    'Unlimited'
  );
  expect(screen.getByTestId('usage-puzzle-hints').textContent).toContain(
    '13 / 15'
  );
  expect(screen.getByTestId('usage-hosted-spaces').textContent).toContain(
    '0 / 1'
  );
  expect(screen.getAllByText('Resets at midnight UTC').length).toBeGreaterThan(
    0
  );

  const plans = screen.getByTestId('usage-see-plans');
  expect(plans.textContent).toContain('See Plus plans');
  fireEvent.click(plans);
  expect(openedBilling).toBe(1);
  expect(screen.queryByTestId('usage-sign-in')).toBeNull();
});

test('exhausted free user sees ad-reward recharge button and inline error retry', () => {
  const [failed, setFailed] = createSignal(false);
  const [attempts, setAttempts] = createSignal(0);

  const screen = renderUsage({
    matchedGames: { remaining: 0, limit: 15 },
    onlineGames: { remaining: 0, limit: 20 },
    puzzlesPlayed: { remaining: 0, limit: 50 },
    ratedPuzzles: { remaining: null, limit: null },
    puzzleHints: { remaining: 0, limit: 15 },
    hostedSpaces: { active: 1, limit: 1 },
    recharge: {
      available: true,
      busy: false,
      get failed() {
        return failed();
      },
      onWatchAd: () => {
        const next = attempts() + 1;
        setAttempts(next);
        setFailed(next === 1);
      },
    },
    canSubscribe: true,
    canSignIn: false,
  });

  expect(screen.getByTestId('usage-matched-games').textContent).toContain(
    '0 / 15'
  );
  expect(screen.getByTestId('usage-online-games').textContent).toContain(
    '0 / 20'
  );
  expect(screen.getByTestId('usage-puzzles-played').textContent).toContain(
    '0 / 50'
  );
  expect(screen.getByTestId('usage-puzzle-hints').textContent).toContain(
    '0 / 15'
  );
  expect(screen.getByTestId('usage-hosted-spaces').textContent).toContain(
    '1 / 1'
  );
  const watchButton = screen.getByTestId('usage-watch-ad');
  expect(watchButton.textContent).toContain(
    'Watch an ad for 3 more games today'
  );
  expect(screen.queryByTestId('usage-ad-error')).toBeNull();

  fireEvent.click(watchButton);
  expect(attempts()).toBe(1);
  expect(screen.getByTestId('usage-ad-error')).toBeDefined();

  fireEvent.click(watchButton);
  expect(attempts()).toBe(2);
  expect(screen.queryByTestId('usage-ad-error')).toBeNull();
});

test('Plus user sees Unlimited across all 6 quotas and NO ad recharge option', () => {
  const screen = renderUsage({
    matchedGames: { remaining: null, limit: null },
    onlineGames: { remaining: null, limit: null },
    puzzlesPlayed: { remaining: null, limit: null },
    ratedPuzzles: { remaining: null, limit: null },
    puzzleHints: { remaining: null, limit: null },
    hostedSpaces: { active: 2, limit: null },
    recharge: null,
    canSubscribe: false,
    canSignIn: false,
  });

  expect(screen.getAllByText('Unlimited')).toHaveLength(6);
  expect(screen.queryByTestId('usage-watch-ad')).toBeNull();
  expect(screen.queryByTestId('usage-see-plans')).toBeNull();
  expect(screen.queryByTestId('usage-sign-in')).toBeNull();
});

test('guest user sees all 6 daily limits and Sign in CTA with NO ad recharge option', () => {
  let signInOpened = 0;
  const screen = renderUsage({
    matchedGames: { remaining: 6, limit: 10 },
    onlineGames: { remaining: 8, limit: 10 },
    puzzlesPlayed: { remaining: 19, limit: 25 },
    ratedPuzzles: { remaining: 14, limit: 20 },
    puzzleHints: { remaining: 3, limit: 5 },
    hostedSpaces: { active: 0, limit: 1 },
    recharge: null,
    canSubscribe: false,
    canSignIn: true,
    onSignIn: () => {
      signInOpened += 1;
    },
  });

  expect(screen.getByTestId('usage-matched-games').textContent).toContain(
    '6 / 10'
  );
  expect(screen.getByTestId('usage-online-games').textContent).toContain(
    '8 / 10'
  );
  expect(screen.getByTestId('usage-puzzles-played').textContent).toContain(
    '19 / 25'
  );
  expect(screen.getByTestId('usage-rated-puzzles').textContent).toContain(
    '14 / 20'
  );
  expect(screen.getByTestId('usage-puzzle-hints').textContent).toContain(
    '3 / 5'
  );
  expect(screen.getByTestId('usage-hosted-spaces').textContent).toContain(
    '0 / 1'
  );
  expect(screen.queryByTestId('usage-watch-ad')).toBeNull();

  const signIn = screen.getByTestId('usage-sign-in');
  expect(signIn.textContent).toContain('Sign in');
  fireEvent.click(signIn);
  expect(signInOpened).toBe(1);
});
