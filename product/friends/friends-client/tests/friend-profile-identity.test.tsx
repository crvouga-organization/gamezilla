import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { MutationStatus } from '@platform/sync-engine-snapshots-client/mutation-status';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { FriendProfileHeader } from '@product/friends-client/friend-profile-header';
import { FriendUserRow } from '@product/friends-client/friend-user-row';
import { FriendUserPlaceholder } from '@product/friends-client/friend-user-screen-content';
import { FriendUserScreenView } from '@product/friends-client/friend-user-screen-view';
import { useFriendRequestFeedback } from '@product/friends-client/use-friend-request-feedback';
import type { FriendshipStatus } from '@product/friends-shared/friends-types';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { markWritten } from '@product/moderation-shared/user-written';
import { STORY_PROFILE_VIEW } from '@product/profile-client/profile-social-story.example';
import type { UserProfileViewResult } from '@product/profile-shared/social-result-queries';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { fakeRowEngine } from './fake-sync-engine';

afterEach(cleanup);

const router = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

test('loading a friend names the profile before their identity is available', () => {
  renderWithI18n(() => (
    <TaskContext
      scope="content"
      viewport={{ width: 390, height: 844 }}
      destination={router}
    >
      <FriendUserPlaceholder
        presence="loading"
        onRetry={() => Promise.resolve()}
      />
    </TaskContext>
  ));
  expect(screen.getByText('Loading profile…')).toBeVisible();
});

const MORGAN = '5a1e0000-0000-4000-8000-000000000003';
const PRIVATE_PROFILE: UserProfileViewResult = {
  ...STORY_PROFILE_VIEW,
  userId: MORGAN,
  username: markWritten('username', 'morgan'),
  isPrivateAccount: true,
  canSendFriendRequest: false,
};

function requestEngine() {
  const [delivery, setDelivery] = createSignal<MutationStatus | null>();
  const [latest, setLatest] = createSignal<MutationStatus>('confirmed');
  const [online, setOnline] = createSignal(false);
  const engine = fakeRowEngine(
    () => {
      throw new Error('Unexpected row read');
    },
    {
      status: {
        getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, online: online() }),
        subscribe: () => () => undefined,
      },
      mutationFeedback: (name, scope) => {
        expect(name).toBe('sendFriendRequest');
        const request = scope?.['requestId'];
        expect(scope).toEqual(
          request ? { requestId: request } : { toUserId: MORGAN }
        );
        const read = () => (request === 'current' ? delivery() : latest());
        return {
          getHydrated: () => read() !== undefined,
          getSnapshot: () => {
            const status = read();
            if (!status) return [];
            return [
              {
                mutationId: 'send',
                status,
                rejectionId: status === 'rejected' ? 'refusal' : null,
                code: status === 'rejected' ? 'FRIENDS_BLOCKED' : null,
                message: null,
              },
            ];
          },
          subscribe: () => () => undefined,
        };
      },
    }
  );
  return { engine, setDelivery, setLatest, setOnline };
}

function OutgoingProfile(props: {
  readonly username: string;
  readonly requestId: () => string | null;
  readonly status: FriendshipStatus;
  readonly view: UserProfileViewResult | null;
  readonly held: () => boolean;
  readonly cancelRequest: () => Promise<void>;
}) {
  const done = () => Promise.resolve();
  const noop = () => undefined;
  const outcome = useFriendRequestFeedback({
    userId: () => MORGAN,
    outgoingRequestId: props.requestId,
  });
  return (
    <FriendUserScreenView
      presence="shown"
      profile={{
        userId: MORGAN,
        username: markWritten('username', props.username),
        avatarConfig: null,
      }}
      requestOutcome={outcome()}
      status={props.status}
      profileView={props.view}
      identityHeld={props.held()}
      sectionsHeld={props.held()}
      headToHead={(name) => (
        <Narrative purpose="summary">Played with {name()}</Narrative>
      )}
      actions={{
        addFriend: done,
        confirmRequest: done,
        deleteRequest: done,
        cancelRequest: props.cancelRequest,
        unblock: done,
      }}
      confirming={null}
      onChanged={noop}
      onRetry={done}
      onRequestRemove={noop}
      onRequestBlock={noop}
      onRequestReport={noop}
      onCancelConfirm={noop}
      onRemove={done}
      onBlock={done}
      onReport={done}
    />
  );
}

function renderOutgoingRequest(username = 'morgan', width = 390) {
  const harness = createHarnessClock();
  const fixture = requestEngine();
  const [requestId, setRequestId] = createSignal<string | null>('current');
  const [status, setStatus] = createSignal<FriendshipStatus>('none');
  const [view, setView] = createSignal<UserProfileViewResult | null>(null);
  const [held, setHeld] = createSignal(false);
  const cancelRequest = mock(() => Promise.resolve());
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext viewport={{ width, height: 844 }} destination={router}>
        <ModerationProvider rules={shippedModerationRules()}>
          <SyncEngineProvider value={fixture.engine}>
            <OutgoingProfile
              username={username}
              requestId={requestId}
              status={requestId() ? 'pending_outgoing' : status()}
              view={view()}
              held={held}
              cancelRequest={cancelRequest}
            />
          </SyncEngineProvider>
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return {
    ...fixture,
    setRequestId,
    setStatus,
    setView,
    setHeld,
    cancelRequest,
  };
}

test('only a grant for the person being viewed offers Add friend', () => {
  const { setRequestId, setView } = renderOutgoingRequest();
  const add = () => screen.queryByRole('button', { name: 'Add friend' });
  setRequestId(null);
  setView(PRIVATE_PROFILE);
  flush();
  expect(add()).toBeNull();
  const allowed = { ...PRIVATE_PROFILE, canSendFriendRequest: true };
  setView(allowed);
  flush();
  expect(add()).toBeEnabled();
  setView({ ...allowed, userId: 'another-person' });
  flush();
  expect(add()).toBeNull();
  setView(null);
  flush();
  expect(add()).toBeNull();
});

test('a restriction on sending keeps existing requests actionable', () => {
  const { setRequestId, setView, setStatus, setHeld, setDelivery } =
    renderOutgoingRequest();
  setView(PRIVATE_PROFILE);
  setDelivery('pending');
  setHeld(true);
  flush();
  expect(screen.getByRole('button', { name: 'Cancel request' })).toBeEnabled();
  expect(screen.getByTestId(Handles.friendRequestPending)).toBeVisible();
  setRequestId(null);
  setStatus('pending_incoming');
  flush();
  for (const name of ['Accept', 'Decline']) {
    expect(screen.getByRole('button', { name })).toBeEnabled();
  }
  expect(screen.queryByRole('button', { name: 'Add friend' })).toBeNull();
});

test('a profile keeps Cancel available and only says Request sent after sharing', () => {
  const { setDelivery, setOnline, cancelRequest } = renderOutgoingRequest();
  const cancel = screen.getByRole('button', { name: 'Cancel request' });
  expect(cancel).toBeEnabled();
  expect(screen.getByText('Request pending')).toBeVisible();
  expect(screen.queryByText('Request sent')).toBeNull();
  setDelivery(null);
  flush();
  expect(screen.getByText('Request pending')).toBeVisible();
  expect(screen.queryByText('Request sent')).toBeNull();
  setDelivery('pending');
  flush();
  expect(screen.getByTestId(Handles.friendRequestPending)).toHaveTextContent(
    'Your friend request will be shared when the connection returns.'
  );
  expect(screen.queryByText('Request sent')).toBeNull();
  setOnline(true);
  flush();
  expect(screen.getByTestId(Handles.friendRequestPending)).toHaveTextContent(
    'Sharing your friend request…'
  );
  expect(screen.queryByText('Request sent')).toBeNull();
  expect(screen.getByRole('button', { name: 'Cancel request' })).toBe(cancel);
  setDelivery('confirmed');
  flush();
  expect(screen.queryByTestId(Handles.friendRequestPending)).toBeNull();
  expect(screen.getByText('Request sent')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Cancel request' })).toBe(cancel);
  cancel.click();
  expect(cancelRequest).toHaveBeenCalledTimes(1);
});

test('a retained refusal suppresses sent and remains visible by person after rollback', () => {
  const { setDelivery, setLatest, setRequestId } = renderOutgoingRequest();
  setDelivery('rejected');
  flush();
  const refusal = () => screen.getByTestId(Handles.friendRequestRefusal);
  expect(refusal()).toHaveTextContent('Friend request not sent.');
  expect(screen.queryByText('Request sent')).toBeNull();
  expect(screen.queryByText('Request pending')).toBeNull();
  setLatest('rejected');
  setRequestId(null);
  setDelivery(null);
  flush();
  expect(refusal()).toHaveTextContent('the person is unavailable');
  expect(screen.queryByRole('button', { name: 'Cancel request' })).toBeNull();
  expect(screen.queryByText('Request sent')).toBeNull();
  setLatest('confirmed');
  flush();
  expect(screen.queryByTestId(Handles.friendRequestRefusal)).toBeNull();
  expect(screen.queryByText('Request sent')).toBeNull();
});

test('a profile names what you played with this person until you block them', () => {
  const { setRequestId, setStatus } = renderOutgoingRequest();
  expect(screen.getByText('Played with @morgan')).toBeVisible();
  setRequestId(null);
  setStatus('blocked_by_me');
  flush();
  expect(screen.queryByText('Played with @morgan')).toBeNull();
});

test('a new outgoing request does not inherit an older confirmation or refusal', () => {
  const { setRequestId, setLatest } = renderOutgoingRequest();
  setRequestId('older');
  flush();
  expect(screen.getByText('Request sent')).toBeVisible();
  setRequestId('current');
  flush();
  expect(screen.getByText('Request pending')).toBeVisible();
  setLatest('rejected');
  flush();
  expect(screen.queryByTestId(Handles.friendRequestRefusal)).toBeNull();
  expect(screen.queryByText('Request sent')).toBeNull();
});

test.each([12, 32])(
  'the profile shows a complete %i-character username once, under a short title',
  (length) => {
    // regression: friend-profile-valid-username-clipped
    const username = 'w'.repeat(length);
    const { setView } = renderOutgoingRequest(username, 320);
    setView({
      ...PRIVATE_PROFILE,
      username: markWritten('username', username),
    });
    flush();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Player'
    );
    expect(
      screen.getAllByRole('heading', { name: `@${username}` })
    ).toHaveLength(1);
    const identity = screen.getByRole('heading', {
      level: 2,
      name: `@${username}`,
    });
    expect(identity).toHaveTextContent(`@${username}`);
    expect(identity).not.toHaveClass('truncate');
    const joined = screen.getByText('Joined November 2023');
    expect(joined).toBeVisible();
    expect(joined.closest('[data-kind="profile-facts"]')).toBeInTheDocument();
  }
);

test('the line for the joining date is there before the date is', () => {
  const [joinedAt, setJoinedAt] = createSignal<string | null | undefined>(
    undefined
  );
  const { container } = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <ModerationProvider rules={shippedModerationRules()}>
        <FriendProfileHeader
          profile={{
            userId: MORGAN,
            username: markWritten('username', 'morgan'),
            avatarConfig: null,
          }}
          joinedAt={joinedAt()}
        />
      </ModerationProvider>
    </TaskContext>
  ));
  const lines = () =>
    [...container.querySelectorAll('p')].map((line) => line.textContent);
  expect(lines()).toEqual(['\u00a0']);
  setJoinedAt('2023-11-02T18:00:00.000Z');
  flush();
  expect(lines()).toEqual(['Joined November 2023']);
  setJoinedAt(null);
  flush();
  expect(lines()).toEqual([]);
});

test('a friend stays named while availability and profile sections are pending', () => {
  const { setHeld, setRequestId, setStatus } = renderOutgoingRequest();
  setRequestId(null);
  setStatus('friends');
  setHeld(true);
  flush();
  const name = screen.getByRole('heading', { level: 2, name: '@morgan' });
  expect(name).toBeVisible();
  const checking = screen.getByText('Checking availability…');
  expect(checking).toHaveAttribute('role', 'status');
  expect(checking).toHaveAttribute('aria-live', 'polite');
  expect(screen.queryByText('Played with @morgan')).toBeNull();
  setHeld(false);
  flush();
  expect(screen.getByRole('heading', { level: 2, name: '@morgan' })).toBe(name);
  expect(screen.queryByText('Checking availability…')).toBeNull();
  expect(screen.getByText('Played with @morgan')).toBeVisible();
});

test('someone whose name is not known is called a player, never a piece of their id', () => {
  // regression: a-person-was-named-by-a-piece-of-their-id
  const nobody = {
    userId: MORGAN,
    username: markWritten('username', ''),
    avatarConfig: null,
  };
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <ModerationProvider rules={shippedModerationRules()}>
        <FriendProfileHeader profile={nobody} joinedAt={null} />
        <FriendUserRow profile={nobody} onPress={() => undefined} />
      </ModerationProvider>
    </TaskContext>
  ));
  expect(screen.getByRole('heading', { name: 'Player' })).toBeVisible();
  expect(screen.getAllByText('Player')).toHaveLength(2);
  expect(document.body).not.toHaveTextContent(MORGAN.slice(0, 8));
});
