import type { AppTabSpec } from './app-tabs';

export const STORY_APP_TABS: readonly AppTabSpec[] = [
  {
    name: 'Spaces',
    href: '/',
    label: 'Spaces',
    destination: 'spaces',
    testID: 'tab-spaces',
    alsoActiveUnder: ['/space'],
  },
  {
    name: 'Search',
    href: '/search',
    label: 'Search',
    destination: 'search',
    testID: 'tab-search',
  },
  {
    name: 'Notifications',
    href: '/notifications',
    label: 'Notifications',
    destination: { inbox: () => () => 0 },
    testID: 'tab-notifications',
  },
  {
    name: 'ProfileTab',
    href: '/profile',
    label: 'Profile',
    destination: 'profile',
    testID: 'tab-profile',
    alsoActiveUnder: ['/more'],
  },
];

export const STORY_LONG_APP_TABS: readonly AppTabSpec[] = STORY_APP_TABS.map(
  (tab) => ({ ...tab, label: `${tab.label} and everything else` })
);

export function storyAppTabsWithUnread(unread: number): readonly AppTabSpec[] {
  return STORY_APP_TABS.map((tab) =>
    typeof tab.destination === 'object'
      ? { ...tab, destination: { inbox: () => () => unread } }
      : tab
  );
}
