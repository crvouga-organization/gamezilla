import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';
import {
  RecommendedFriendCard,
  RecommendedFriendsView,
} from '@product/friends-client/recommended-friends-section';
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

import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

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
  expect(pictured?.closest('a')?.getAttribute('href')).toBe(
    `/profile/user/${PICTURED}`
  );
  expect(
    screen.getByRole('button', { name: 'Add friend (@CleanDove541)' })
  ).toHaveTextContent('Add');
  expect(pictured?.querySelector('svg')).not.toBeNull();
  expect(pictured?.getAttribute('data-placeholder')).toBeNull();
  expect(bare?.getAttribute('data-placeholder')).toBeNull();
  expect(bare?.textContent).toContain('N');
});

test('a refreshed suggestion keeps Add focused and follows the same person after reordering', () => {
  const first = suggestion(PICTURED, 'CleanDove541', STORED_AVATAR);
  const other = suggestion(NO_PICTURE, 'NakedCrab414', null);
  const [people, setPeople] = createSignal([first, other]);
  const add = mock((_userId: string) => {});
  const open = mock((_userId: string) => {});
  renderWide(() => (
    <RecommendedFriendsView
      people={people()}
      sentIds={new Set<string>()}
      onOpen={open}
      onAdd={add}
    />
  ));
  const button = screen.getByRole('button', {
    name: 'Add friend (@CleanDove541)',
  });
  button.focus();
  const renamed = suggestion(PICTURED, 'BlueDove541', STORED_AVATAR);
  setPeople([renamed, other]);
  flush();
  expect(document.activeElement === button).toBe(true);
  const updated = () =>
    screen.getByRole('button', { name: 'Add friend (@BlueDove541)' });
  expect(updated()).toBe(button);
  setPeople([{ ...other }, { ...renamed }]);
  flush();
  expect(updated()).toBe(button);
  button.click();
  screen.getByRole('link', { name: /BlueDove541/ }).click();
  expect(add.mock.calls).toEqual([[PICTURED]]);
  expect(open.mock.calls).toEqual([[PICTURED]]);
});

test('a suggestion shows sending until the request is stored and restores Add after a failure', () => {
  const [sending, setSending] = createSignal(new Set<string>());
  const [sent, setSent] = createSignal(new Set<string>());
  renderWide(() => (
    <RecommendedFriendsView
      people={[
        suggestion(PICTURED, 'CleanDove541', STORED_AVATAR),
        suggestion(NO_PICTURE, 'NakedCrab414', null),
      ]}
      sendingIds={sending()}
      sentIds={sent()}
      onOpen={() => undefined}
      onAdd={(id) => setSending(new Set([id]))}
    />
  ));
  const add = () =>
    screen.getByRole('button', { name: 'Add friend (@CleanDove541)' });
  add().click();
  flush();
  expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled();
  expect(screen.queryByText('Request sent')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Add friend (@NakedCrab414)' })
  ).toBeEnabled();
  setSending(new Set<string>());
  flush();
  expect(add()).toBeEnabled();
  add().click();
  setSent(new Set([PICTURED]));
  setSending(new Set<string>());
  flush();
  const link = screen.getByRole('link', {
    name: /CleanDove541.*Request pending/,
  });
  expect(screen.queryByText('Request sent')).toBeNull();
  expect(link).toHaveAttribute('href', `/profile/user/${PICTURED}`);
  expect(
    screen.queryByRole('button', { name: 'Add friend (@CleanDove541)' })
  ).toBeNull();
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
  expect(pictured?.closest('a')?.getAttribute('href')).toBe(
    `/profile/user/${PICTURED}`
  );
  expect(pictured?.querySelector('svg')).not.toBeNull();
  expect(pictured?.getAttribute('data-placeholder')).toBeNull();
  expect(bare?.getAttribute('data-placeholder')).toBeNull();
  expect(bare?.textContent).toContain('N');
});
