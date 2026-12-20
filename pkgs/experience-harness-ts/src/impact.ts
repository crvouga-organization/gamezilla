import type { Scenario } from './contracts';

const domains: Record<string, string[]> = {
  friends: ['social', 'spaces'],
  notifications: ['social', 'matchmaking'],
  search: ['social', 'auth', 'navigation'],
  profile: ['social', 'auth', 'account', 'profile'],
  billing: ['account'],
  spaces: ['spaces', 'games', 'matchmaking'],
  game: ['games', 'matchmaking', 'spaces'],
  matchmaking: ['matchmaking'],
  chess: ['games', 'matchmaking'],
  puzzle: ['games'],
  hearts: ['games', 'matchmaking'],
  sokoban: ['games'],
  numberlink: ['games'],
  pong: ['games', 'matchmaking'],
  quoridor: ['games', 'matchmaking'],
  battleship: ['games', 'matchmaking'],
  'connect-four': ['games', 'matchmaking'],
  'word-tiles': ['games', 'matchmaking'],
  'light-cycles': ['games', 'matchmaking'],
};
export function affects(s: Scenario, path: string) {
  if (/^(docs|audits|\.github)\/|\.md$|^apps\/review-harness-ts\//.test(path))
    return false;
  const dir = path.split('/')[1] ?? '';
  const entry = Object.entries(domains).find(
    ([key]) => dir === key || dir.startsWith(key + '-')
  );
  return !entry || entry[1].some((f) => s.features.includes(f));
}
