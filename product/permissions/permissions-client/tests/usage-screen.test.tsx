import { afterEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  type UsageQuotaRow,
  UsageScreenView,
  type UsageScreenViewProps,
} from '@product/permissions-client/usage-screen-view';
import { cleanup, render } from '@solidjs/testing-library';
import { mergeProps } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const STILL_ROUTER: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const RESET = Date.parse('2026-03-09T00:00:00.000Z');

function renderUsage(
  props: Partial<UsageScreenViewProps> = {},
  locale = 'en',
  harness = createHarnessClock({ startMs: RESET - 1 })
) {
  const i18n = setupI18n({ locale, messages: { [locale]: {} } });
  const base: UsageScreenViewProps = mergeProps(
    {
      isLoading: false,
      matchedGames: { remaining: 10, limit: 15 },
      onlineGames: { remaining: 16, limit: 20 },
      puzzlesPlayed: { remaining: 40, limit: 50 },
      ratedPuzzles: { remaining: null, limit: null },
      puzzleHints: { remaining: 11, limit: 15 },
      hostedSpaces: { active: 0, limit: 1 },
    },
    props
  );
  return render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={harness.clock} timers={harness.timers}>
        <TaskContext
          viewport={{ width: 1024, height: 768 }}
          destination={STILL_ROUTER}
        >
          <UsageScreenView
            isLoading={base.isLoading}
            matchedGames={base.matchedGames}
            onlineGames={base.onlineGames}
            puzzlesPlayed={base.puzzlesPlayed}
            ratedPuzzles={base.ratedPuzzles}
            puzzleHints={base.puzzleHints}
            hostedSpaces={base.hostedSpaces}
          />
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));
}

function dailyQuotas(resetsAtMs: number) {
  const row = { remaining: 0, limit: 5, resetsAtMs };
  return {
    matchedGames: row,
    onlineGames: row,
    puzzlesPlayed: row,
    ratedPuzzles: row,
    puzzleHints: row,
  };
}

test.each(['en-US', 'en-GB', 'fr'])(
  'the next policy reset uses the %s clock once for daily quotas only',
  (locale) => {
    const harness = createHarnessClock({ startMs: RESET - 1 });
    const screen = renderUsage(dailyQuotas(RESET), locale, harness);
    const local = new Date(RESET).toLocaleString(locale, {
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
    const reset = screen.getByText(/midnight UTC/);
    expect(reset.textContent).toContain(local);
    expect(reset.closest('section')).toBe(
      screen.getByTestId('usage-rated-puzzles').closest('section')
    );
    expect(
      screen.getByTestId('usage-hosted-spaces').closest('section')?.textContent
    ).not.toContain(local);
    expect(harness.clock.nextDueAt()).toBeNull();
  }
);

test('an open screen follows the policy at midnight without polling', () => {
  const harness = createHarnessClock({ startMs: RESET - 1 });
  const unlimited = { remaining: null, limit: null };
  const [row, setRow] = createSignal<UsageQuotaRow>(
    dailyQuotas(RESET).matchedGames
  );
  const screen = renderUsage(
    {
      get matchedGames() {
        return row();
      },
      onlineGames: unlimited,
      puzzlesPlayed: unlimited,
      ratedPuzzles: unlimited,
      puzzleHints: unlimited,
      hostedSpaces: { active: 1, limit: 1 },
    },
    'en',
    harness
  );
  const before = screen.getByText(/local time/).textContent;
  harness.clock.advance(1);
  setRow({ remaining: 5, limit: 5, resetsAtMs: RESET + 86_400_000 });
  flush();
  expect(screen.getByText(/local time/).textContent).not.toBe(before);
  setRow(unlimited);
  flush();
  expect(screen.queryByText(/midnight UTC/)).toBeNull();
  expect(screen.getByTestId('usage-hosted-spaces').textContent).toContain(
    '1 / 1 active'
  );
  expect(harness.clock.nextDueAt()).toBeNull();
});

test.each([Number.NaN, RESET - 86_400_000, RESET + 1, RESET + 86_400_000])(
  'an invalid or stale reset (%s) only gives the known UTC rule',
  (resetsAtMs) => {
    const screen = renderUsage(dailyQuotas(resetsAtMs));
    expect(screen.getByText('Resets at midnight UTC')).toBeDefined();
  }
);

test('different reset times do not imply that all limits refresh together', () => {
  const screen = renderUsage({
    ...dailyQuotas(RESET),
    puzzleHints: { remaining: 1, limit: 3, resetsAtMs: RESET + 86_400_000 },
  });
  expect(screen.getByText('Resets at midnight UTC')).toBeDefined();
});

test('usage distinguishes remaining daily allowances from active hosted spaces', () => {
  const screen = renderUsage({ hostedSpaces: { active: 1, limit: 2 } });
  expect(screen.getAllByText('Resets at midnight UTC')).toHaveLength(1);
  expect(screen.getByTestId('usage-matched-games').textContent).toContain(
    '10 / 15 left'
  );
  expect(screen.getByTestId('usage-hosted-spaces').textContent).toContain(
    '1 / 2 active'
  );
  expect(
    screen.getByTestId('usage-hosted-spaces').closest('[role="group"]')
  ).not.toBe(
    screen.getByTestId('usage-matched-games').closest('[role="group"]')
  );
});

test('a zero hosting allowance reads as unavailable, not an exhausted daily limit', () => {
  const screen = renderUsage({ hostedSpaces: { active: 0, limit: 0 } });
  const row = screen.getByTestId('usage-hosted-spaces');
  expect(row.textContent).toContain('Not available');
  expect(row.textContent).not.toContain('0 / 0');
});

test('usage keeps its rows hidden until the policy and counts load', () => {
  const screen = renderUsage({ isLoading: true });
  expect(screen.getByTestId('usage-loading')).toBeDefined();
  expect(screen.queryByTestId('usage-matched-games')).toBeNull();
  expect(screen.queryByTestId('usage-hosted-spaces')).toBeNull();
});

test('a configured policy shows all six rows and the reset without offering plans', () => {
  const screen = renderUsage({
    matchedGames: { remaining: 12, limit: 15 },
    onlineGames: { remaining: 18, limit: 20 },
    puzzlesPlayed: { remaining: 42, limit: 50 },
    ratedPuzzles: { remaining: null, limit: null },
    puzzleHints: { remaining: 13, limit: 15 },
    hostedSpaces: { active: 0, limit: 1 },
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

  expect(screen.queryByTestId('usage-see-offer')).toBeNull();
  expect(screen.queryByTestId('usage-sign-in')).toBeNull();
});

test('exhausted quotas show a reset without ad, billing or sign-in prompts', () => {
  const screen = renderUsage({
    matchedGames: { remaining: 0, limit: 15 },
    onlineGames: { remaining: 0, limit: 20 },
    puzzlesPlayed: { remaining: 0, limit: 50 },
    ratedPuzzles: { remaining: null, limit: null },
    puzzleHints: { remaining: 0, limit: 15 },
    hostedSpaces: { active: 1, limit: 1 },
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
  expect(screen.getByText('Resets at midnight UTC')).toBeDefined();
  expect(screen.queryByTestId('usage-watch-ad')).toBeNull();
  expect(screen.queryByTestId('usage-see-offer')).toBeNull();
  expect(screen.queryByTestId('usage-sign-in')).toBeNull();
  expect(screen.queryByText(/Recharge|Plus|watch an ad/i)).toBeNull();
});

test('unlimited usage displays all six rows and the active hosting count for everyone', () => {
  const screen = renderUsage({
    matchedGames: { remaining: null, limit: null },
    onlineGames: { remaining: null, limit: null },
    puzzlesPlayed: { remaining: null, limit: null },
    ratedPuzzles: { remaining: null, limit: null },
    puzzleHints: { remaining: null, limit: null },
    hostedSpaces: { active: 2, limit: null },
  });

  expect(screen.getByTestId('usage-hosted-spaces').textContent).toContain(
    '2 active'
  );
  expect(screen.getAllByText('Unlimited')).toHaveLength(6);
  expect(screen.queryByText(/midnight UTC/)).toBeNull();
  expect(screen.queryByTestId('usage-watch-ad')).toBeNull();
  expect(screen.queryByTestId('usage-see-offer')).toBeNull();
  expect(screen.queryByTestId('usage-sign-in')).toBeNull();
});

test('a configured policy can count remaining rated starts without requesting sign-in', () => {
  const screen = renderUsage({
    matchedGames: { remaining: 6, limit: 10 },
    onlineGames: { remaining: 8, limit: 10 },
    puzzlesPlayed: { remaining: 19, limit: 25 },
    ratedPuzzles: { remaining: 14, limit: 20 },
    puzzleHints: { remaining: 3, limit: 5 },
    hostedSpaces: { active: 0, limit: 1 },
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

  expect(screen.queryByTestId('usage-sign-in')).toBeNull();
});
