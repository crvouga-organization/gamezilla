import { afterEach, expect, test } from 'bun:test';
import { SearchScreenView } from '@libs/search-client-ts/search-screen-view';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import type { AppRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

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
  query = 'jor'
): HTMLElement {
  const harness = createHarnessClock();
  const { container } = renderWithI18n(() => (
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
            failed: false,
            results: [],
          }}
          renderUserRow={() => null}
          aside={<Observation testId="requests-column">column</Observation>}
          requests={<Observation testId="requests-entry">entry</Observation>}
          onQueryChange={() => undefined}
          onSelectRecent={() => undefined}
          onClearRecent={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return container;
}

// regression: search-phone-hides-friend-requests
test('a phone shows the friend requests entry under the search field', () => {
  const container = renderSearch(PHONE);
  const entry = screen.getByTestId('requests-entry');
  const controls = container.querySelector(
    '[data-component="CollectionControls"]'
  );
  expect(controls?.contains(entry)).toBe(true);
  expect(screen.queryByTestId('requests-column')).toBe(null);
});

test('a desktop lists them in the column instead, never twice', () => {
  renderSearch(DESKTOP);
  expect(screen.getByTestId('requests-column')).toBeTruthy();
  expect(screen.queryByTestId('requests-entry')).toBe(null);
});

// regression: search-long-query-empty-heading-overflow
test('a long search remains editable without being repeated in the empty heading', () => {
  const query = 'a_really_long_username_that_keeps_going_and_going';
  renderSearch(PHONE, query);
  expect(screen.getByRole('searchbox', { name: 'Search people' })).toHaveValue(
    query
  );
  expect(
    screen.getByText('No people found', { exact: true })
  ).toBeInTheDocument();
  expect(screen.queryByText(`No people found for “${query}”`)).toBeNull();
  expect(
    screen.getByText('Check the spelling or try a different username.')
  ).toBeInTheDocument();
});
