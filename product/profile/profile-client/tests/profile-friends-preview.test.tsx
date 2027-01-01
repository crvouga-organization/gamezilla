import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { StoryFriendsStats } from '@product/profile-client/profile-story.example';
import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

function showFriends(count: number) {
  renderWithI18n(() => (
    <TaskContext viewport={{ width: 320, height: 568 }}>
      <StoryFriendsStats count={count} />
    </TaskContext>
  ));
  return screen.getByRole('button', { name: /^All friends/ });
}

test('All friends keeps its preview below the title and leaves the total to the profile', () => {
  const row = showFriends(1284);
  const preview = row.querySelector<HTMLElement>(
    '[data-component="AvatarGroup"]'
  );
  expect(screen.getByText('All friends').nextElementSibling).toContainElement(
    preview
  );
  expect(preview?.querySelector('[data-component="Avatar"]')).toBeVisible();
  expect(row).toHaveAccessibleName('All friends');
});

test('All friends stays available without an empty preview on a first visit', () => {
  const row = showFriends(0);
  expect(row).toBeEnabled();
  expect(row.querySelector('[data-component="AvatarGroup"]')).toBeNull();
});
