import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { Observation } from '@platform/ui-evidence-client/testing';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import {
  markWritten,
  writtenText,
} from '@product/moderation-shared/user-written';
import {
  NO_MATCHES_YET,
  ProfileBioMetaView,
} from '@product/profile-client/profile-bio-meta-view';
import { ProfileEditScreenView } from '@product/profile-client/profile-edit-screen-view';
import { ProfileScreenView } from '@product/profile-client/profile-screen-view';
import { STORY_IDENTITY } from '@product/profile-client/profile-story.example';
import {
  type ProfileTabKey,
  SocialProfileTabs,
} from '@product/profile-client/social-profile-tabs-view';
import type { UserProfileViewResult } from '@product/profile-shared/social-result-queries';
import { USERNAME_MAX_LENGTH } from '@product/profile-shared/username';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const PHONE = { width: 414, height: 714 };
const SOCIAL_NAME = 'DeterminedSparrow2026';
const SOCIAL_VIEW: UserProfileViewResult = {
  userId: STORY_IDENTITY.profileId,
  username: writtenText('username', SOCIAL_NAME),
  locationLabel: null,
  playStyle: null,
  joinedAt: null,
  friendsCount: 0,
  mutualFriendsCount: 0,
  matchesCount: 0,
  winsCount: 0,
  distanceKm: null,
  isPrivateAccount: false,
  canViewProfile: true,
  canViewActivity: true,
  canViewFriends: true,
  canViewMatches: true,
  canViewStats: true,
  canViewPresence: true,
  canSendFriendRequest: false,
  canInviteToSpace: false,
};
const DESKTOP = { width: 1280, height: 900 };

const STILL = {
  clock: { now: () => Date.parse('2024-01-01T00:00:00.000Z') },
  timers: {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  },
};

function Tabs(props: { readonly mounted: (() => void) | undefined }) {
  props.mounted?.();
  return (
    <SocialProfileTabs
      userId={STORY_IDENTITY.profileId}
      isOwnProfile
      activeTab="stats"
      onTabChange={() => undefined}
      profileView={SOCIAL_VIEW}
    />
  );
}

function mountProfile(
  friends: boolean,
  onChangeAvatar = () => {},
  viewport = PHONE,
  social?: {
    readonly username?: string;
    readonly onOpenFriends?: () => void;
    readonly loading?: () => boolean;
    readonly onTabs?: () => void;
    readonly onCount?: () => void;
  }
): HTMLElement {
  function Count() {
    social?.onCount?.();
    return <Observation testId={Handles.profileFriendsCount}>11</Observation>;
  }
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <TaskContext
        viewport={viewport}
        destination={router}
        collection={viewport}
      >
        <ModerationProvider rules={shippedModerationRules()}>
          <ProfileScreenView
            status={social?.loading?.() ? 'loading' : 'ready'}
            identity={
              social === undefined
                ? STORY_IDENTITY
                : {
                    ...STORY_IDENTITY,
                    username: markWritten(
                      'username',
                      social.username ?? SOCIAL_NAME
                    ),
                  }
            }
            standInName={null}
            usernameChange={null}
            friendsCount={friends ? <Count /> : undefined}
            profileView={social === undefined ? null : SOCIAL_VIEW}
            tabsContent={
              social !== undefined ? (
                <Tabs mounted={social.onTabs} />
              ) : undefined
            }
            onOpenFriends={social?.onOpenFriends}
            onShareProfile={() => undefined}
            onChangeAvatar={onChangeAvatar}
            onEditProfile={() => undefined}
            onOpenSettings={() => undefined}
            onRetry={() => Promise.resolve()}
          />
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return container;
}

// regression: profile-friends-fact-grows-when-ready
test('the identity reserves both facts while the profile is loading', async () => {
  const [loading, setLoading] = createSignal(true);
  const open = mock(() => {});
  mountProfile(true, undefined, PHONE, { loading, onOpenFriends: open });
  const facts = screen.getByTestId(Handles.profileFacts);
  expect(facts.textContent).toContain('Friends');
  expect(facts.textContent).toContain('Joined –');
  expect(screen.queryByTestId(Handles.profileFriendsCount)).toBeNull();
  expect(screen.queryByTestId(Handles.profileFriendsStats)).toBeNull();
  const friends = screen.getByRole('button', { name: /All friends/ });
  expect(facts.contains(friends)).toBe(true);
  expect(friends).toHaveClass('hitTarget');
  const padding = friends.querySelector('.py-ui-sm');
  expect(padding).toContainElement(
    screen.getByText('Friends', { selector: 'p' })
  );
  expect(friends).toBeDisabled();
  friends.click();
  expect(open).not.toHaveBeenCalled();
  setLoading(false);
  await waitFor(() =>
    expect(facts.textContent).toContain('Joined November 2023')
  );
  expect(screen.getByTestId(Handles.profileFriendsStats)).toBe(friends);
  expect(friends).toBeEnabled();
  expect(padding).toContainElement(
    screen.getByTestId(Handles.profileFriendsCount)
  );
  expect(friends).not.toContainElement(
    screen.getByText('Joined November 2023')
  );
  friends.click();
  expect(open).toHaveBeenCalledTimes(1);
});

// regression: profile-share-arrives-beside-edit
test('Share holds its place beside Edit profile and waits for the profile', async () => {
  const [loading, setLoading] = createSignal(true);
  mountProfile(true, undefined, PHONE, { loading });
  const share = screen.getByRole('button', { name: 'Share profile' });
  expect(share).toBeDisabled();
  setLoading(false);
  await waitFor(() => expect(share).toBeEnabled());
  expect(screen.getByRole('button', { name: 'Share profile' })).toBe(share);
});

// regression: profile-facts-on-two-lines
test('the two facts share one line, though only one of them can be pressed', () => {
  mountProfile(true, undefined, DESKTOP, {
    onOpenFriends: mock(() => {}),
  });
  const facts = screen.getByTestId(Handles.profileFacts);
  expect(facts.contains(screen.getByTestId(Handles.profileFriendsStats))).toBe(
    true
  );
  expect(facts).toHaveClass('md:flex-row', 'md:items-center');
});

// regression: profile-quick-actions-space-navigation
test('profile quick actions open the avatar editor and omit space browsing', () => {
  const changeAvatar = mock(() => {});
  mountProfile(true, changeAvatar);
  expect(screen.queryByRole('button', { name: 'Browse spaces' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Quick actions' })).toBeNull();
  screen.getByRole('button', { name: 'Customize your dinosaur' }).click();
  expect(changeAvatar).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('link', { name: /^Settings/ })).toHaveAttribute(
    'href',
    '/more'
  );
});

test('Edit profile destinations expose the same URLs to the browser and the router', () => {
  const navigate = mock((_href: string) => undefined);
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={PHONE} destination={router}>
      <ProfileEditScreenView
        status="loading"
        identity={null}
        onRetry={() => Promise.resolve()}
        onNavigate={navigate}
      />
    </TaskContext>
  ));
  for (const [name, href] of [
    [/^Username/, '/profile/handle'],
    [/^Dinosaur studio/, '/profile/avatar'],
    [/^Location & play style/, '/profile/details'],
    [/^Social privacy/, '/profile/social-privacy'],
    [/^Account privacy/, '/profile/privacy'],
  ] as const) {
    const row = screen.getByRole('link', { name });
    expect(row).toHaveAttribute('href', href);
    row.click();
    expect(navigate).toHaveBeenLastCalledWith(href);
  }
  expect(navigate).toHaveBeenCalledTimes(5);
});

test.each([12, USERNAME_MAX_LENGTH])(
  'Edit profile gives a %i-character handle its own wrapping line under Username',
  (length) => {
    const username = 'w'.repeat(length);
    renderWithI18n(() => (
      <TaskContext viewport={{ width: 320, height: 700 }} destination={router}>
        <ModerationProvider rules={shippedModerationRules()}>
          <ProfileEditScreenView
            status="ready"
            identity={{
              ...STORY_IDENTITY,
              username: markWritten('username', username),
            }}
            onRetry={() => Promise.resolve()}
            onNavigate={() => undefined}
          />
        </ModerationProvider>
      </TaskContext>
    ));
    const link = screen.getByRole('link', { name: `Username @${username}` });
    const handle = screen.getByText(`@${username}`);
    const title = screen.getByText('Username');
    expect(link).toHaveAttribute('href', '/profile/handle');
    expect(title.nextElementSibling).toContainElement(handle);
    expect(handle.closest('.truncate')).toBeNull();
  }
);

test('a failed profile preview keeps retry in the menu after all five destinations', () => {
  const retry = mock(() => Promise.resolve());
  renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <TaskContext scope="content" viewport={PHONE} destination={router}>
        <ProfileEditScreenView
          status="failed"
          identity={null}
          onRetry={retry}
          onNavigate={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const privacy = screen.getByRole('link', { name: /^Account privacy/ });
  const action = screen.getByRole('button', { name: 'Try again' });
  expect(action.closest('[data-component="ToastStack"]')).toBeNull();
  expect(
    privacy.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  action.click();
  expect(retry).toHaveBeenCalledTimes(1);
});

// regression: profile-identity-holds-no-facts
test('the identity shows how many friends and when they joined', () => {
  mountProfile(true);
  const facts = screen.getByTestId(Handles.profileFacts);
  expect(facts.textContent).toContain('Friends');
  expect(facts.contains(screen.getByTestId(Handles.profileFriendsCount))).toBe(
    true
  );
  expect(facts.textContent).toContain('Joined');
  expect(facts.textContent).toContain('November 2023');
});

test('without a friends sub only the facts it knows: when they joined', () => {
  mountProfile(false);
  const facts = screen.getByTestId(Handles.profileFacts);
  expect(facts.textContent).not.toContain('Friends');
  expect(facts.textContent).toContain('Joined');
});

// regression: profile-joined-date-arrives-late
test('the joined line is held before the date is known', () => {
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={PHONE} destination={router}>
      <ModerationProvider rules={shippedModerationRules()}>
        <ProfileScreenView
          status="ready"
          identity={{ ...STORY_IDENTITY, joinedAt: null }}
          standInName={null}
          usernameChange={null}
          onChangeAvatar={() => undefined}
          onEditProfile={() => undefined}
          onOpenSettings={() => undefined}
          onRetry={() => Promise.resolve()}
        />
      </ModerationProvider>
    </TaskContext>
  ));
  const facts = screen.getByTestId(Handles.profileFacts);
  expect(facts.textContent).toContain('Joined –');
});

// regression: profile-stat-placeholder-shifts-when-numbers-arrive
test('the numbers replace their placeholders instead of rewriting them', async () => {
  const [view, setView] = createSignal<UserProfileViewResult | null>(null);
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={PHONE} destination={router}>
      <ModerationProvider rules={shippedModerationRules()}>
        <ProfileBioMetaView view={view()} reserveStats hideFriendsCount />
      </ModerationProvider>
    </TaskContext>
  ));
  const placeholders = screen.getAllByText(NO_MATCHES_YET);
  setView({ ...SOCIAL_VIEW, matchesCount: 4, winsCount: 4 });
  await waitFor(() => expect(screen.getAllByText('4')).toHaveLength(2));
  for (const placeholder of placeholders)
    expect(placeholder.isConnected).toBe(false);
});

test('a record that has not started is named instead of counted as zeros', () => {
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={PHONE} destination={router}>
      <ModerationProvider rules={shippedModerationRules()}>
        <ProfileBioMetaView view={SOCIAL_VIEW} reserveStats hideFriendsCount />
      </ModerationProvider>
    </TaskContext>
  ));
  const record = screen.getByTestId('profile-record-not-started');
  expect(record.textContent).toContain('No matches yet');
  expect(screen.queryByText('Win rate')).toBeNull();
});

const lineStyles = (card: Element | null) =>
  [...(card?.querySelectorAll('.text') ?? [])]
    .map((line) =>
      [...line.classList].filter((name) => /^text[A-Z]/.test(name)).join(' ')
    )
    .sort();

// regression: profile-jumps-when-record-is-empty
test('an empty record takes the place its placeholder held', () => {
  const [view, setView] = createSignal<UserProfileViewResult | null>(null);
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={PHONE} destination={router}>
      <ModerationProvider rules={shippedModerationRules()}>
        <ProfileBioMetaView view={view()} reserveStats hideFriendsCount />
      </ModerationProvider>
    </TaskContext>
  ));
  const held = lineStyles(
    screen.getByText('Win rate').closest('[data-component="Pressable"]')
  );
  expect(held).toHaveLength(2);
  setView(SOCIAL_VIEW);
  flush();
  expect(lineStyles(screen.getByTestId('profile-record-not-started'))).toEqual(
    held
  );
});

// regression: the-number-of-the-open-tab-did-nothing
test('a number says when the tab it opens is open already', () => {
  const [active, choose] = createSignal<ProfileTabKey>('activity');
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={PHONE} destination={router}>
      <ModerationProvider rules={shippedModerationRules()}>
        <ProfileBioMetaView
          view={{ ...SOCIAL_VIEW, matchesCount: 4, winsCount: 1 }}
          tabs={{ active: active(), choose }}
        />
      </ModerationProvider>
    </TaskContext>
  ));
  const number = (name: string): HTMLElement => {
    const tile = screen.getByText(name).closest('button');
    if (tile === null) throw new Error(`${name} cannot be pressed`);
    return tile;
  };
  const open = (): readonly string[] =>
    ['Friends', 'Matches', 'Win rate'].filter(
      (name) => number(name).getAttribute('aria-current') === 'true'
    );
  expect(open()).toEqual([]);
  for (const name of ['Matches', 'Win rate', 'Friends']) {
    number(name).click();
    flush();
    expect(open()).toEqual([name]);
  }
});

test("another person's profile still counts their matches from zero", () => {
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={PHONE} destination={router}>
      <ModerationProvider rules={shippedModerationRules()}>
        <ProfileBioMetaView view={SOCIAL_VIEW} reserveStats />
      </ModerationProvider>
    </TaskContext>
  ));
  expect(screen.queryByTestId('profile-record-not-started')).toBeNull();
  expect(screen.getByText('Matches')).toBeDefined();
});

// regression: profile-phone-avatar-echoes-header
for (const width of [320, 390]) {
  test(`the editable portrait, full handle and facts share the responsive card at ${width}px`, () => {
    const username =
      width === 320 ? 'W'.repeat(USERNAME_MAX_LENGTH) : 'WisePuma650';
    mountProfile(true, undefined, { ...PHONE, width }, { username });
    const portrait = screen.getByRole('button', {
      name: 'Customize your dinosaur',
    });
    const card = portrait.closest('[data-component="ProfileIdentity"]');
    expect(portrait.querySelector('[data-component="Avatar"]')).not.toBeNull();
    expect(card).toContainElement(
      screen.getByRole('heading', { name: `@${username}` })
    );
    const facts = screen.getByTestId(Handles.profileFacts);
    expect(card).toContainElement(facts);
    expect(facts).toHaveAttribute('data-kind', 'profile-facts');
  });
}

test('on a desktop the picture is large, overlapping the identity banner', () => {
  const container = mountProfile(true, () => {}, DESKTOP);
  const avatar = container.querySelector<HTMLElement>(
    '[data-component="ProfileIdentity"] [data-component="Avatar"]'
  );
  expect(avatar?.style.width).toBe('160px');
});

// regression: profile-joined-date-outweighs-name
test('the joined date is a quiet caption, not a stat beside the friends count', () => {
  mountProfile(true);
  const facts = screen.getByTestId(Handles.profileFacts);
  const strip = facts.querySelector('[data-component="MetricStrip"]');
  expect(strip?.textContent ?? '').not.toContain('November 2023');
  expect(facts.textContent).toContain('Joined November 2023');
});

// regression: profile-change-avatar-button-cut-off
test('the profile portrait itself opens the studio and stays free of text', () => {
  mountProfile(true);
  const changes = screen.getAllByRole('button', {
    name: 'Customize your dinosaur',
  });
  expect(changes).toHaveLength(1);
  expect(changes[0]?.querySelector('[data-component="Avatar"]')).not.toBeNull();
  expect(changes[0]?.textContent?.trim()).toBe('');
});

test('the mobile profile action row fills its available width and wraps', () => {
  mountProfile(true, undefined, PHONE, {});
  const share = screen.getByRole('button', { name: 'Share profile' });
  const row = share.closest('[data-component="StackHorizontal"]');
  expect(row?.classList.contains('w-full')).toBe(true);
  expect(row?.classList.contains('flex-wrap')).toBe(true);
  expect(
    row?.contains(screen.getByRole('button', { name: 'Edit profile' }))
  ).toBe(true);
});

test('the action row keeps Edit and Share, leaving dinosaur editing on the portrait', () => {
  mountProfile(true, undefined, PHONE, {});
  const portrait = screen.getByRole('button', {
    name: 'Customize your dinosaur',
  });
  expect(portrait.tabIndex).toBe(0);
  const edit = screen.getByRole('button', { name: 'Edit profile' });
  const row = edit.closest('[data-component="StackHorizontal"]');
  expect(row?.querySelectorAll('button')).toHaveLength(2);
  expect(row).toContainElement(
    screen.getByRole('button', { name: 'Share profile' })
  );
  expect(screen.queryByRole('button', { name: 'Dinosaur studio' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Privacy' })).toBeNull();
});

test('the mobile tabbed profile omits the redundant destinations below the tabs', () => {
  mountProfile(true, undefined, PHONE, {});
  expect(
    screen.getByRole('tablist', { name: 'Profile sections' })
  ).toBeDefined();
  expect(
    screen.queryByRole('heading', { name: 'People and settings' }) === null
  ).toBe(true);
});

test('checking profile layout only constructs each active slot once', () => {
  const onTabs = mock(() => {});
  const onCount = mock(() => {});
  mountProfile(true, undefined, PHONE, { onTabs, onCount });
  expect(onTabs).toHaveBeenCalledTimes(1);
  expect(onCount).toHaveBeenCalledTimes(1);
});

test('the social profile presents the friends count once above the tabs', () => {
  const openFriends = mock(() => {});
  mountProfile(true, undefined, PHONE, { onOpenFriends: openFriends });
  const friends = screen.getByTestId(Handles.profileFriendsStats);
  expect(
    friends.contains(screen.getByTestId(Handles.profileFriendsCount))
  ).toBe(true);
  expect(screen.getAllByText('Friends', { selector: 'p' })).toHaveLength(1);
  friends.click();
  expect(openFriends).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('tab', { name: 'Friends' })).toBeDefined();
  expect(screen.getByRole('tab', { name: 'Matches' })).toBeDefined();
});

test('the mobile profile can wrap a long username', () => {
  mountProfile(true, undefined, PHONE, {});
  const name = screen.getByTestId(Handles.profileDisplayUsername);
  expect(name.textContent).toBe('@DeterminedSparrow2026');
  expect(name.classList.contains('truncate')).toBe(false);
});

function nameRowOf(username: string | null): string {
  const { container } = renderWithI18n(() => (
    <TaskContext scope="content" viewport={PHONE} destination={router}>
      <ModerationProvider rules={shippedModerationRules()}>
        <ProfileScreenView
          status="ready"
          identity={{
            ...STORY_IDENTITY,
            username:
              username === null ? null : markWritten('username', username),
          }}
          standInName={null}
          usernameChange={null}
          onChangeAvatar={() => undefined}
          onEditProfile={() => undefined}
          onOpenSettings={() => undefined}
          onRetry={() => Promise.resolve()}
        />
      </ModerationProvider>
    </TaskContext>
  ));
  const name = container.querySelector(
    `[data-testid="${Handles.profileDisplayUsername}"]`
  );
  const row = name?.closest('.min-h-ui-control-lg')?.className ?? '';
  cleanup();
  return row;
}

test('the name row is one height before and after a long name arrives', () => {
  // regression: profile-long-username-shifts-layout
  const unread = nameRowOf(null);
  expect(unread).toContain('min-h-ui-control-lg');
  expect(nameRowOf('DeterminedSparrow2026')).toBe(unread);
  expect(nameRowOf('Sparrow')).toBe(unread);
});
