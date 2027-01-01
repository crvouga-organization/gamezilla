import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SearchScreenView } from '@product/search-client/search-screen-view';

import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

function renderSearch(
  size: { width: number; height: number },
  query = 'jor',
  retry?: () => Promise<unknown>
) {
  const harness = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        scope="content"
        viewport={size}
        destination={router}
        collection={size}
      >
        <SearchScreenView
          query={query}
          recentQueries={[]}
          search={{
            searching: false,
            needsConnection: false,
            failed: retry !== undefined,
            results: [],
          }}
          renderUserRow={() => null}
          onRetry={retry}
          onQueryChange={() => undefined}
          onSelectRecent={() => undefined}
          onClearRecent={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

test.each([PHONE, DESKTOP])(
  'Search has no standalone friend requests or recommendations at %p',
  (size) => {
    renderSearch(size, '');
    expect(screen.getByRole('searchbox')).toBeVisible();
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.queryByText('Friend requests')).toBeNull();
    expect(screen.queryByText('People you may know')).toBeNull();
  }
);

// regression: search-long-query-empty-heading-overflow
test('a long search remains editable without being repeated in the empty heading', () => {
  const query = 'a_really_long_username_that_keeps_going_and_going';
  renderSearch(PHONE, query);
  expect(
    screen.getByRole('searchbox', { name: 'Search games and people' })
  ).toHaveValue(query);
  expect(
    screen.getByText('No people found', { exact: true })
  ).toBeInTheDocument();
  expect(screen.queryByText(`No people found for “${query}”`)).toBeNull();
  expect(
    screen.getByText(
      'Check the spelling or try another username, location, or play style.'
    )
  ).toBeInTheDocument();
});

test('landscape search recovery scrolls below the pinned controls', () => {
  let retries = 0;
  renderSearch({ width: 844, height: 390 }, 'jor', () =>
    Promise.resolve(retries++)
  );
  const retry = screen.getByRole('button', { name: 'Try again' });
  const body = retry.closest('[data-component="ScreenBodyScrollView"]');
  expect(body).toBeTruthy();
  expect(body?.contains(screen.getByRole('searchbox'))).toBe(false);
  retry.click();
  expect(retries).toBe(1);
});
