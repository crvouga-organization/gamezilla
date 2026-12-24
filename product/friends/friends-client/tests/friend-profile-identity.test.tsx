import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { FriendProfileHeader } from '@product/friends-client/friend-profile-header';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { markWritten } from '@product/moderation-shared/user-written';

import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

test('the primary profile identity exposes the complete valid 32-character username', () => {
  // regression: friend-profile-valid-username-clipped
  const username = 'wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww';
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <ModerationProvider rules={shippedModerationRules()}>
        <FriendProfileHeader
          profile={{
            userId: '5a1e0000-0000-4000-8000-000000000003',
            username: markWritten('username', username),
            avatarConfig: null,
          }}
        />
      </ModerationProvider>
    </TaskContext>
  ));
  const identity = screen.getByRole('heading', {
    level: 2,
    name: `@${username}`,
  });
  expect(identity).toHaveTextContent(`@${username}`);
  expect(identity).not.toHaveClass('truncate');
});
