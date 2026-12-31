import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import {
  EMPTY_ACTIVITY,
  POPULATED_ACTIVITY,
} from '@product/game-matchmaking-client/profile-match-activity.example';
import { ProfileMatchActivityView } from '@product/game-matchmaking-client/profile-match-activity-view';
import { cleanup, within } from '@solidjs/testing-library';

afterEach(cleanup);

test('all-time figures stay distinct from the five dated match results', () => {
  const { container } = renderWithI18n(() => (
    <ProfileMatchActivityView
      state={POPULATED_ACTIVITY}
      onRetry={() => Promise.resolve()}
    />
  ));
  const view = within(container);
  expect(view.getByTestId('profile-matches-finished').textContent).toContain(
    '12'
  );
  const feed = within(view.getByTestId('profile-match-activity-feed'));
  expect(feed.getAllByText(/^Started /)).toHaveLength(5);
  expect(feed.getAllByText('Won')).toHaveLength(2);
  expect(feed.getAllByText('Lost')).toHaveLength(2);
  expect(feed.getAllByText('Draw')).toHaveLength(1);
});

test('an empty match record says there are no matches yet, with no row of zeros, and explains where to find an opponent', () => {
  const { container } = renderWithI18n(() => (
    <ProfileMatchActivityView
      state={EMPTY_ACTIVITY}
      onRetry={() => Promise.resolve()}
    />
  ));
  const view = within(container);
  expect(view.queryByTestId('profile-matches-finished')).toBeNull();
  expect(view.queryByTestId('profile-matches-won')).toBeNull();
  const empty = view.getByTestId('profile-match-activity-empty').textContent;
  expect(empty).toContain('No matches yet');
  expect(empty).toContain('Find an opponent in a space');
  expect(view.queryByTestId('profile-match-activity-feed')).toBeNull();
});

// regression: layout-shift-profile-match-reading
test('while the local database is still being read the cards keep their place', () => {
  const { container } = renderWithI18n(() => (
    <ProfileMatchActivityView
      state={{ kind: 'reading' }}
      onRetry={() => Promise.resolve()}
    />
  ));
  const view = within(container);
  expect(view.getByText('Match stats')).toBeDefined();
  expect(view.getByText('Recent match activity')).toBeDefined();
  expect(view.getByText('Finished')).toBeDefined();
  expect(view.queryByTestId('profile-matches-finished')).toBeNull();
});
