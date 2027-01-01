import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { profileEntryTab } from '@product/profile-client/profile-screen';
import { STORY_PROFILE_VIEW } from '@product/profile-client/profile-social-story.example';
import { SocialProfileTabsView } from '@product/profile-client/social-profile-tabs-view';
import { cleanup, screen, within } from '@solidjs/testing-library';

afterEach(cleanup);

function showStats(
  owner: boolean,
  canViewStats = true,
  standings?: string,
  winsCount = STORY_PROFILE_VIEW.winsCount
) {
  renderWithI18n(() => (
    <TaskContext viewport={{ width: 320, height: 700 }}>
      <SocialProfileTabsView
        isOwnProfile={owner}
        showBadges={owner}
        activeTab={profileEntryTab('stats')}
        onTabChange={() => undefined}
        profileView={{ ...STORY_PROFILE_VIEW, canViewStats, winsCount }}
        activity={null}
        friends={null}
        leaderboard={standings}
      />
    </TaskContext>
  ));
  expect(
    screen.getByRole('tab', { name: 'Stats', selected: true })
  ).toBeVisible();
  return within(screen.getByRole('tabpanel', { name: 'Stats' }));
}

test('profile links open Stats and preserve the Matches return destination', () => {
  expect(profileEntryTab('stats')).toBe('stats');
  expect(profileEntryTab('matches')).toBe('matches');
  expect(profileEntryTab(undefined)).toBe('activity');
  expect(profileEntryTab('unknown')).toBe('activity');
});

const UNAVAILABLE = 'Standings are unavailable for this profile.';

test('a visitor can distinguish unknown wins, no wins and one win', () => {
  expect(showStats(false, true, undefined, null).queryByText(/win/)).toBeNull();
  cleanup();
  expect(
    showStats(false, true, undefined, 0).getByText('0 wins')
  ).toBeVisible();
  cleanup();
  expect(showStats(false, true, undefined, 1).getByText('1 win')).toBeVisible();
});

test.each([true, false])(
  'without standings, Stats only adds figures missing from the header (owner %s)',
  (owner) => {
    const panel = showStats(owner);
    expect(panel.getByText(UNAVAILABLE)).toBeVisible();
    expect(panel.queryByText('Matches')).toBeNull();
    expect(panel.queryByText('Win rate')).toBeNull();
    if (owner) expect(panel.queryByText(/wins/i)).toBeNull();
    else expect(panel.getByText('27 wins')).toBeVisible();
  }
);

test('a standings provider takes precedence and privacy guards both branches', () => {
  const panel = showStats(true, true, 'Standings');
  expect(panel.getByText('Standings')).toBeVisible();
  expect(panel.queryByText(UNAVAILABLE)).toBeNull();
  for (const provider of [undefined, 'Standings']) {
    cleanup();
    const hidden = showStats(false, false, provider);
    expect(hidden.getByText('Stats are private')).toBeVisible();
    expect(hidden.queryByText(/Standings|wins/)).toBeNull();
  }
});
