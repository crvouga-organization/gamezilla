import { afterEach, beforeAll, expect, test } from 'bun:test';
import { RecommendedFriendCard } from '@product/friends-client/recommended-friends-section';
import type { RecommendedFriend } from '@product/friends-shared/recommended-friends-query';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { writtenText } from '@product/moderation-shared/user-written';
import { prefetchAvatarStyles } from '@product/profile-client/avatar-style';
import { FriendsRowsSection } from '@product/profile-client/social-profile-tabs-view';
import {
  createDefaultAvatarConfig,
  serializeAvatarConfig,
} from '@product/profile-shared/avatar-config';
import type { UserFriendEntry } from '@product/profile-shared/social-result-queries';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';

import { cleanup } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

afterEach(cleanup);
beforeAll(prefetchAvatarStyles);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const PICTURED = '5a1e0000-0000-4000-8000-000000000021';
const NO_PICTURE = '5a1e0000-0000-4000-8000-000000000022';
const STORED_AVATAR = serializeAvatarConfig(
  createDefaultAvatarConfig('clean-dove')
);

function renderWide(ui: () => JSX.Element): HTMLElement {
  const { container } = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 1440, height: 900 }}>
      <ModerationProvider rules={shippedModerationRules()}>
        <TaskSession scope="content" destination={router}>
          {ui()}
        </TaskSession>
      </ModerationProvider>
    </TaskContext>
  ));
  return container;
}

function avatars(container: HTMLElement): Element[] {
  return [...container.querySelectorAll('[data-component="Avatar"]')];
}

function suggestion(
  userId: string,
  username: string,
  avatarConfig: string | null
): RecommendedFriend {
  return {
    userId,
    username: writtenText('username', username),
    avatarConfig,
    distanceKm: null,
    mutualFriendsCount: 0,
    score: 1,
    reasons: [],
  };
}

function friend(
  userId: string,
  username: string,
  avatarConfig: string | null
): UserFriendEntry {
  return {
    userId,
    username: writtenText('username', username),
    avatarConfig,
    isMutual: false,
    relation: 'friend',
    liveSpaceId: null,
    liveSpaceTitle: null,
  };
}

// regression: recommended-friends-avatars-missing
test('people you may know show their own avatar, or their initials without one', () => {
  const container = renderWide(() => (
    <>
      <RecommendedFriendCard
        person={suggestion(PICTURED, 'CleanDove541', STORED_AVATAR)}
        sent={false}
        onOpen={() => undefined}
        onAdd={() => undefined}
      />
      <RecommendedFriendCard
        person={suggestion(NO_PICTURE, 'NakedCrab414', null)}
        sent={false}
        onOpen={() => undefined}
        onAdd={() => undefined}
      />
    </>
  ));
  const [pictured, bare] = avatars(container);
  expect(pictured?.querySelector('svg')).not.toBeNull();
  expect(pictured?.getAttribute('data-placeholder')).toBeNull();
  expect(bare?.getAttribute('data-placeholder')).toBeNull();
  expect(bare?.textContent).toContain('N');
});

// regression: profile-friends-tab-avatars-missing
test('a profile’s friends tab shows each friend’s own avatar', () => {
  const container = renderWide(() => (
    <FriendsRowsSection
      friends={[
        friend(PICTURED, 'CleanDove541', STORED_AVATAR),
        friend(NO_PICTURE, 'NakedCrab414', null),
      ]}
    />
  ));
  const [pictured, bare] = avatars(container);
  expect(pictured?.querySelector('svg')).not.toBeNull();
  expect(pictured?.getAttribute('data-placeholder')).toBeNull();
  expect(bare?.getAttribute('data-placeholder')).toBeNull();
  expect(bare?.textContent).toContain('N');
});
