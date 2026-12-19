import type { Scenario } from './contracts';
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
    sources,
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
    'friends/friend-request-accept',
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
