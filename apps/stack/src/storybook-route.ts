export type StoryRoute = {
  readonly pathname: string;
  readonly tab: boolean;
  readonly spaceBody: false | 'shell' | 'story';
  readonly spaceTitle?: string | undefined;
};

const STORY_GAME_TITLES: readonly (readonly [string, string])[] = [
  ['battleship', 'Battleship'],
  ['chess', 'Chess'],
  ['connect-four', 'Connect Four'],
  ['hearts', 'Hearts'],
  ['light-cycles', 'Light Cycles'],
  ['numberlink', 'Numberlink'],
  ['pong', 'Pong'],
  ['quoridor', 'Quoridor'],
  ['sokoban', 'Sokoban'],
  ['word-tiles', 'Word Tiles'],
];

function storySpaceTitle(family: string): string {
  if (family.startsWith('screens-puzzle-feed-')) return 'Puzzle Feed';
  if (family === 'screens-puzzle-challenges') return 'Puzzle Challenges';
  if (family.startsWith('screens-puzzle-packs')) return 'Puzzle Packs';
  if (family === 'screens-game-home-how-to-play') return 'Quoridor';
  const game = STORY_GAME_TITLES.find(([slug]) =>
    family.startsWith(`screens-games-${slug}`)
  );
  return game?.[1] ?? 'Connect Four';
}

const TAB_ROUTES: Readonly<Record<string, string>> = {
  'screens-spaces-home': '/',
  'screens-search-people': '/search',
  'screens-notifications-inbox': '/notifications',
  'screens-notifications-friends': '/notifications',
  'screens-profile-tab': '/profile',
  'screens-profile-friends-tab': '/profile',
  'screens-profile-dashboard': '/profile',
  'profile-match-activity': '/profile',
  'profile-match-leaderboard': '/profile',
  'screens-space-live-spaces': '/',
  'screens-shell-signed-out-notice': '/',
};

const STACK_ROUTES: Readonly<Record<string, string>> = {
  'screens-daily-puzzles': '/daily',
  'screens-daily-puzzle-archive': '/daily/story-game',
  'screens-settings-index': '/more',
  'screens-settings-performance': '/more/performance',
  'screens-settings-about': '/more/about',
  'screens-settings-sync': '/more/sync',
  'screens-settings-connection': '/more/troubleshooting',
  'screens-settings-client-config': '/more/client-config',
  'screens-account': '/more/account',
  'screens-account-devices': '/more/account/devices',
  'screens-account-device-detail': '/more/account/device/story-device',
  'screens-privacy': '/profile/privacy',
  'screens-billing': '/more/billing',
  'screens-profile-edit': '/profile/edit',
  'screens-profile-details': '/profile/details',
  'screens-profile-social-privacy': '/profile/social-privacy',
  'screens-settings-legal': '/privacy',
  'screens-account-sign-in': '/more/account',
  'screens-account-email-sign-in': '/more/account',
  'screens-account-sign-out': '/more/account',
  'screens-shell-performance-monitor': '/more/performance',
  'screens-profile-handle': '/profile/handle',
  'screens-profile-avatar': '/profile/avatar',
  'screens-friends-list': '/profile/friends',
  'screens-friends-user': '/profile/user/story-person',
  'screens-inspector-client-events': '/client/events',
  'screens-inspector-client-sql': '/client/sql',
  'screens-shell-sso-callback': '/sso-callback',
  'screens-matchmaking-link': '/chess/multiplayer',
  'screens-puzzle-feed-link': '/chess/puzzle/story-puzzle',
  'screens-space-join': '/space/story-room',
  'screens-space-stopped': '/space/story-room',
  'screens-space-unreachable': '/space/story-room',
  'screens-space-stop': '/space/story-room',
  'screens-space-leave': '/space/story-room',
  'screens-spaces-members': '/space/story-room',
  'screens-spaces-members-viewpoint': '/space/story-room',
  'screens-space-activity': '/space/story-room',
  'screens-spaces-remove-person': '/space/story-room',
  'screens-spaces-rename': '/space/story-room',
  'screens-spaces-share': '/space/story-room',
};

const SPACE_FAMILIES = [
  'screens-games-',
  'screens-matchmaking-',
  'screens-game-home',
  'screens-game-sessions-',
  'screens-history-',
  'screens-puzzle-feed-',
  'screens-puzzle-packs-',
  'screens-puzzle-challenges',
];

const SELF_FRAMED_SPACE_BODIES = new Set(['screens-space-home']);

export function storyRoute(id: string, override?: StoryRoute): StoryRoute {
  if (override) return override;
  const family = id.split('--')[0] ?? id;
  const tab = TAB_ROUTES[family];
  if (tab !== undefined) return { pathname: tab, tab: true, spaceBody: false };
  if (SELF_FRAMED_SPACE_BODIES.has(family))
    return { pathname: '/space/story-room', tab: false, spaceBody: 'story' };
  if (
    STACK_ROUTES[family] === undefined &&
    SPACE_FAMILIES.some((prefix) => family.startsWith(prefix))
  )
    return {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle: storySpaceTitle(family),
    };
  return {
    pathname: STACK_ROUTES[family] ?? '/not-found',
    tab: false,
    spaceBody: false,
  };
}
