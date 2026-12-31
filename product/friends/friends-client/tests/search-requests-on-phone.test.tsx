import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SearchScreenView } from '@product/search-client/search-screen-view';

import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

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
  let columns = 0;
  function RequestsColumn() {
    columns++;
    return <Observation testId="requests-column">column</Observation>;
  }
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
            failed: retry !== undefined,
            results: [],
          }}
          renderUserRow={() => null}
          aside={<RequestsColumn />}
          requests={<Observation testId="requests-entry">entry</Observation>}
          onRetry={retry}
          onQueryChange={() => undefined}
          onSelectRecent={() => undefined}
          onClearRecent={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return { container, columns: () => columns };
}

// regression: search-phone-hides-friend-requests
test('a phone shows the friend requests entry under the search field', () => {
  const { container, columns } = renderSearch(PHONE);
  expect(columns()).toBe(0);
  const entry = screen.getByTestId('requests-entry');
  const controls = container.querySelector(
    '[data-component="CollectionControls"]'
  );
  expect(controls?.contains(entry)).toBe(true);
  expect(screen.queryByTestId('requests-column')).toBe(null);
});

test('a desktop lists them in the column instead, never twice', () => {
  const { columns } = renderSearch(DESKTOP);
  expect(columns()).toBe(1);
  expect(screen.getByTestId('requests-column')).toBeTruthy();
  expect(screen.queryByTestId('requests-entry')).toBe(null);
});

test('resizing search creates the requests column only when entering wide layout', () => {
  const [width, setWidth] = createSignal(PHONE.width);
  const { columns } = renderSearch({
    get width() {
      return width();
    },
    height: PHONE.height,
  });
  expect(columns()).toBe(0);
  setWidth(DESKTOP.width);
  flush();
  expect(columns()).toBe(1);
  expect(screen.getByTestId('requests-column')).toBeInTheDocument();
  expect(screen.queryByTestId('requests-entry')).toBeNull();
  setWidth(PHONE.width);
  flush();
  expect(screen.queryByTestId('requests-column')).toBeNull();
  expect(screen.getByTestId('requests-entry')).toBeInTheDocument();
  setWidth(DESKTOP.width);
  flush();
  expect(columns()).toBe(2);
  expect(screen.getByTestId('requests-column')).toBeInTheDocument();
});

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
