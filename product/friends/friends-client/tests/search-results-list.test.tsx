import { afterEach, beforeAll, expect, test } from 'bun:test';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { markWritten } from '@product/moderation-shared/user-written';
import { SearchScreenView } from '@product/search-client/search-screen-view';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

beforeAll(prefetchDeferred);
afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const PHONE = { width: 390, height: 844 };

function renderResults(failed = false) {
  let retries = 0;
  const harness = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        scope="content"
        viewport={PHONE}
        destination={router}
        collection={PHONE}
      >
        <SearchScreenView
          query="jor"
          recentQueries={[]}
          search={{
            searching: false,
            needsConnection: false,
            failed,
            retry: () => {
              retries++;
            },
            results: [
              {
                userId: 'u1',
                username: markWritten('username', 'jordan'),
                avatarConfig: null,
              },
              {
                userId: 'u2',
                username: markWritten('username', 'jordyn'),
                avatarConfig: null,
              },
            ],
          }}
          renderUserRow={(user) => <Observation>{user.username}</Observation>}
          onQueryChange={() => undefined}
          onSelectRecent={() => undefined}
          onClearRecent={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return () => retries;
}

// regression: search-list-engine-in-startup-chunk
test('the people found by a search are listed once the list has been prefetched', () => {
  renderResults();
  expect(screen.getByTestId(Handles.searchResults)).toBeTruthy();
  expect(screen.getByText('jordan')).toBeTruthy();
  expect(screen.getByText('jordyn')).toBeTruthy();
});

test('a failed refresh keeps cached matches with a retry action', () => {
  const retries = renderResults(true);
  expect(screen.getByText('jordan')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
  expect(retries()).toBe(1);
});
