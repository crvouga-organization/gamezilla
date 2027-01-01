import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { EmptyMatchActivity } from '@product/game-matchmaking-client/profile-match-activity.example';
import { EmptyMatchLeaderboard } from '@product/game-matchmaking-client/profile-match-leaderboard.example';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { markWritten } from '@product/moderation-shared/user-written';
import { ProfileScreenView } from '@product/profile-client/profile-screen-view';
import {
  STORY_IDENTITY,
  StoryFriendsActions,
  StoryFriendsCount,
  StoryFriendsPlaying,
  StoryFriendsStats,
} from '@product/profile-client/profile-story.example';

import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const PHONE = { width: 390, height: 844 };

test('a first visit keeps profile actions above the match record and adds no actions section', () => {
  // regression: profile-actions-displace-match-record
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={PHONE} destination={router} collection={PHONE}>
        <ModerationProvider rules={shippedModerationRules()}>
          <ProfileScreenView
            status="ready"
            identity={{
              ...STORY_IDENTITY,
              username: markWritten('username', 'crvouga'),
            }}
            standInName={null}
            usernameChange={null}
            friendsStats={<StoryFriendsStats count={0} />}
            friendsCount={<StoryFriendsCount count={0} />}
            friendsActions={<StoryFriendsActions />}
            friendsPlaying={<StoryFriendsPlaying />}
            matchActivity={<EmptyMatchActivity />}
            leaderboard={<EmptyMatchLeaderboard />}
            onChangeAvatar={() => undefined}
            onEditProfile={() => undefined}
            onOpenSettings={() => undefined}
            onRetry={() => Promise.resolve()}
          />
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  const stats = screen.getByRole('heading', { name: 'Match stats' });
  expect(screen.queryByRole('heading', { name: 'Quick actions' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Dinosaur studio' })).toBeNull();
  const before = Node.DOCUMENT_POSITION_FOLLOWING;
  for (const name of ['Customize your dinosaur', 'Edit profile']) {
    const action = screen.getByRole('button', { name });
    expect(action.compareDocumentPosition(stats) & before).toBe(before);
  }
});
