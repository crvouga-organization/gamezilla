import type { Scenario } from './contracts';
import { observedSources } from './observations';
export const names = [
  'Alice',
  'Basil',
  'Clara',
  'Devon',
  'Eli',
  'Flora',
  'Gwen',
  'Hugo',
];
const related: Record<string, string[]> = {
  crowd: [
    'spaces/live-updates',
    'spaces/space-connection-comes-and-goes',
    'spaces/space-interruption-recovery',
    'journeys/join-and-offline',
  ],
  live: ['spaces/space-friend-join'],
  settings: ['friends/friends-gates', 'runtime/opening-readiness'],
  privacy: ['profile/devices'],
  returning: ['profile/finish-signing-in'],
  'offline-name': ['friends/friends-profile-changes'],
  'offline-request': ['friends/social-needs-connection'],
  volume: ['runtime/interface-sound'],
  handoff: ['spaces/space-lifecycle', 'profile/devices'],
  plans: ['billing/billing-plans-details'],
  loading: ['runtime/reaching-the-app'],
  'bot-review': [
    'games/game-history',
    'games/game-session-creation',
    'chess-board/board-authority',
  ],
  'bot-reload': ['games/game-session-creation'],
  'table-draw': ['games/game-session-access', 'games/game-sessions'],
  invitation: ['games/game-session-invitations', 'games/game-choices'],
  solo: [
    'chess/play-multiplayer-chess',
    'games/matched-game-over',
    'games/matched-game-results',
    'matchmaking/being-matched',
  ],
  pairs: ['matchmaking/complete-groups'],
  cancel: ['matchmaking/waiting-for-a-match'],
  trick: [
    'games/multi-seat-games',
    'games/secret-choices',
    'journeys/hearts-first-trick',
  ],
  hearts: ['hearts/hearts-passing', 'hearts/hearts-game-sessions'],
  connect: ['connect-four/play-connect-four'],
  battleship: [
    'battleship/battleship-bots',
    'games/game-session-private-setup',
  ],
  fleets: [
    'games/matched-game-private-setup',
    'battleship/battleship-fleet-placement',
    'games/secret-choices',
  ],
  pong: ['games/finding-an-opponent-without-a-clock'],
  quoridor: ['quoridor/quoridor-bots'],
  'light-cycles': ['light-cycles/light-cycles-bots-and-modes'],
  puzzle: [
    'games/puzzle-guest-play',
    'games/solve-flow',
    'chess/solve-flow',
    'games/puzzle-controls',
    'chess/puzzle-controls',
    'runtime/changing-places',
  ],
  'puzzle-help': ['games/puzzle-guest-play'],
  'puzzle-watch': ['games/puzzle-guest-play'],
  'review-board': ['games/game-history'],
  recovery: ['runtime/connection-restore'],
  'space-links': ['spaces/space-host-leaves'],
};
type Description = Pick<
  Scenario,
  'id' | 'title' | 'description' | 'features' | 'states' | 'routes' | 'sources'
> &
  Partial<Pick<Scenario, 'device' | 'theme'>> & { roles: string[] };
export function journey({
  id,
  title,
  description,
  features,
  roles,
  states,
  routes,
  sources,
  device = 'desktop',
  theme = 'light',
}: Description): Scenario {
  return {
    schema: 1,
    id,
    title,
    description,
    features,
    actors: roles.map((role, i) => ({
      id: String.fromCharCode(65 + i),
      name: names[i] ?? 'Player' + i,
      role,
    })),
    states,
    routes,
    sources: [
      ...new Set([...sources, ...observedSources(id), ...(related[id] ?? [])]),
    ],
    preconditions: ['Clean local stack', 'Independent new browser profiles'],
    outcomes: [description],
    interactions: roles.length > 1 ? states : [],
    device,
    theme,
  };
}
export const socialRoutes = [
  '/profile',
  '/profile/edit',
  '/profile/handle',
  '/search',
  '/notifications',
  '/more/account',
  '/sso-callback',
];
export const spaceRoutes = ['/', '/space/:id'];
export const flagship = journey({
  id: 'full',
  title: 'From strangers to rivals',
  description:
    'Alice and Basil become friends and play in a shared space. Alice meets Clara in blitz while Devon checks an unrelated inbox.',
  features: ['auth', 'social', 'spaces', 'games', 'matchmaking'],
  roles: ['Host · sender', 'Friend · guest', 'Independent player', 'Observer'],
  states: [
    'sign in',
    'profile',
    'pending',
    'accepted',
    'presence',
    'invited',
    'ready',
    'playing',
    'resigned',
    'waiting',
    'matched',
    'watching',
    'checkmate',
    'closed',
    'unaffected',
  ],
  routes: [...socialRoutes, ...spaceRoutes],
  sources: [
    'auth/sign-in',
    'profile/finish-signing-in',
    'friends/friend-request-accept',
    'friends/friend-request-inbox',
    'spaces/space-start',
    'spaces/space-links',
    'spaces/live-updates',
    'spaces/space-host-leaves',
    'games/game-session-creation',
    'games/game-session-invitations',
    'games/game-session-readiness',
    'games/game-session-completion',
    'games/space-follows-the-host',
    'chess/game-session-play',
    'chess/play-multiplayer-chess',
    'chess-board/board-opening',
    'chess-board/board-interaction',
    'journeys/critical-journeys',
    'journeys/game-session',
    'journeys/multiplayer-game',
    'profile/sign-in',
    'friends/people-search',
    'spaces/space-guest-link-join',
    'games/matched-game-watchers',
    'games/finding-an-opponent-after-a-game-session',
    'games/matched-game-results',
  ],
});

export const identityJourneys = {
  claimHandle: journey({
    id: 'handles',
    title: 'Two people, one handle',
    description:
      'Two guests race to save the same name, then resolve the conflict together.',
    features: ['social', 'account'],
    roles: ['Guest', 'Competing guest'],
    routes: ['/profile', '/profile/edit', '/profile/handle'],
    states: ['draft', 'simultaneous save', 'conflict', 'refused', 'saved'],
    sources: ['profile/username-rules'],
  }),
  offlineLogout: journey({
    id: 'logout-away',
    title: 'Sign out while offline',
    description:
      'Sign out locally without a connection. Reconnect and return to the same Google profile.',
    features: ['auth', 'account'],
    roles: ['Returning player'],
    routes: ['/more/account', '/profile'],
    states: ['offline', 'signed out', 'online', 'profile restored'],
    sources: ['profile/offline-sign-in'],
  }),
  everywhere: journey({
    id: 'logout-all',
    title: 'Sign out on both devices',
    description:
      'Alice ends both of her sessions. Clara checks that her own account is still signed in.',
    features: ['auth', 'account'],
    roles: ['Alice', 'Second device', 'Independent account'],
    routes: ['/more/account'],
    states: ['concurrent sessions', 'confirmation', 'signed out', 'unaffected'],
    sources: ['auth/sign-in-ends', 'profile/devices'],
  }),
};

export const blockedPool = journey({
  id: 'blocked-pool',
  title: 'Keep blocked players apart',
  description:
    'After Alice blocks Basil, both seek the same chess game. Clara joins the pool once Alice cancels.',
  features: ['matchmaking', 'games', 'social', 'auth', 'spaces'],
  roles: ['Blocker', 'Blocked player', 'Independent player'],
  routes: [...spaceRoutes, '/profile', '/notifications'],
  states: ['blocked', 'both waiting', 'cancelled', 'paired', 'isolated'],
  sources: [
    'games/matched-game-blocking',
    'friends/friend-block',
    'matchmaking/pair-restrictions',
  ],
});

export const sharedPool = journey({
  id: 'shared-pool',
  title: 'One match across two devices',
  description:
    'Open Alice’s waiting room on a second device. Let Clara join the pool and move control between Alice’s devices while keeping the same match.',
  features: ['auth', 'spaces', 'matchmaking', 'games'],
  roles: ['First device', 'Second device', 'Opponent'],
  routes: [...spaceRoutes, '/more/account'],
  states: ['shared account', 'waiting', 'following', 'matched', 'handoff'],
  sources: [
    'games/finding-an-opponent-devices',
    'matchmaking/search-identity',
    'spaces/space-lifecycle',
  ],
});

export const abortSpec = journey({
  id: 'abort',
  title: 'Abort before the first move',
  description:
    'Two independent hosts are paired. Basil calls off the game before play starts.',
  features: ['matchmaking', 'games'],
  roles: ['First host', 'Second host'],
  routes: spaceRoutes,
  states: ['queue', 'matched', 'abort', 'confirmation', 'no result'],
  sources: ['games/matched-game-abort', 'matchmaking/being-matched'],
});

export const localGames = {
  connectBot: journey({
    id: 'connect-bot',
    title: 'Opening against a Connect Four bot',
    description:
      'Open in the center and build toward the edge. Check each bot reply before taking the next turn.',
    roles: ['Player'],
    features: ['games', 'connect-four'],
    routes: spaceRoutes,
    states: ['bot opponent', 'drop', 'reply', 'turn restored'],
    sources: [
      'connect-four/play-connect-four',
      'connect-four/connect-four-bots',
    ],
  }),
  offlineSpace: journey({
    id: 'offline-space',
    title: 'A space created offline',
    description:
      'Start a space without a connection. Restore the connection, open it on the other device and check the people count.',
    roles: ['Offline host', 'Second device'],
    features: ['auth', 'spaces', 'presence'],
    routes: [...spaceRoutes, '/more/account'],
    states: ['empty', 'offline', 'local space', 'synced', 'one account'],
    sources: [
      'spaces/space-offline-devices',
      'spaces/space-presence-navigation',
    ],
  }),
};
