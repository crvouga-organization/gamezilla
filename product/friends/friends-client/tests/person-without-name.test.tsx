import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { FriendProfileHeader } from '@product/friends-client/friend-profile-header';
import { FriendUserRow } from '@product/friends-client/friend-user-row';
import { FriendUserScreenView } from '@product/friends-client/friend-user-screen-view';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { markWritten } from '@product/moderation-shared/user-written';

import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

afterEach(cleanup);

const MORGAN = '5a1e0000-0000-4000-8000-000000000003';
const NOT_KNOWN_YET = {
  userId: MORGAN,
  username: markWritten('username', ''),
  avatarConfig: null,
};
const router = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};
const { clock, timers } = createHarnessClock();
const done = () => Promise.resolve();
const noop = () => undefined;

function renderOnPhone(children: () => JSX.Element) {
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ModerationProvider rules={shippedModerationRules()}>
        <TaskContext
          scope="content"
          viewport={{ width: 390, height: 844 }}
          destination={router}
        >
          {children()}
        </TaskContext>
      </ModerationProvider>
    </ClockProvider>
  ));
  return container;
}

function renderProfile(presence: 'loading' | 'unreachable') {
  return renderOnPhone(() => (
    <FriendUserScreenView
      presence={presence}
      profile={NOT_KNOWN_YET}
      requestOutcome={null}
      status="none"
      actions={{
        addFriend: done,
        confirmRequest: done,
        deleteRequest: done,
        cancelRequest: done,
        unblock: done,
      }}
      confirming={null}
      onRetry={() => Promise.resolve()}
      onChanged={noop}
      onRequestRemove={noop}
      onRequestBlock={noop}
      onRequestReport={noop}
      onCancelConfirm={noop}
      onRemove={done}
      onBlock={done}
      onReport={done}
    />
  ));
}

// regression: person-titled-with-id
test.each(['loading', 'unreachable'] as const)(
  'a profile that is %s is not titled with an id',
  (presence) => {
    const page = renderProfile(presence);
    expect(screen.getByRole('heading', { name: 'Player' })).toBeVisible();
    expect(page).not.toHaveTextContent(MORGAN.slice(0, 8));
  }
);

test('a person whose name is not known is not called by an id', () => {
  const page = renderOnPhone(() => (
    <>
      <FriendProfileHeader profile={NOT_KNOWN_YET} joinedAt={null} />
      <FriendUserRow profile={NOT_KNOWN_YET} onPress={noop} />
    </>
  ));
  expect(screen.getAllByText('Player')).toHaveLength(2);
  expect(page).not.toHaveTextContent(MORGAN.slice(0, 8));
});
