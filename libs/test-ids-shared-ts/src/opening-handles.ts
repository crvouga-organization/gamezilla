export const OpeningHandles = {
  statusCurrentUser: 'status-current-user',
  tabProfile: 'tab-profile',
  tabSearch: 'tab-search',
  tabNotifications: 'tab-notifications',
  tabSpaces: 'tab-spaces',
  spaceStart: 'space-start',
  spacesHostingCount: 'spaces-hosting-count',
  spacesListReady: 'spaces-list-ready',
  spacesDiscoverTab: 'spaces-discover-tab',
  quickPlay: (family: string) => `quick-play-${family}`,
  quickPlayWith: (kind: string) => `quick-play-with-${kind}`,
} as const;
