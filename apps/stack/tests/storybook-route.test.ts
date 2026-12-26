import { describe, expect, test } from 'bun:test';
import { storyRoute } from '../src/storybook-route';

describe('screen story shell routes', () => {
  test('profile editors and account dialogs retain their real navigation context', () => {
    for (const [family, pathname] of [
      ['screens-matchmaking-link', '/chess/multiplayer'],
      ['screens-puzzles-link', '/chess/puzzle/story-puzzle'],
      ['screens-profile-details', '/profile/details'],
      ['screens-profile-social-privacy', '/profile/social-privacy'],
      ['screens-account-sign-in', '/more/account'],
      ['screens-account-email-sign-in', '/more/account'],
      ['screens-account-sign-out', '/more/account'],
    ] as const) {
      expect(storyRoute(`${family}--default`)).toEqual({
        pathname,
        tab: false,
        spaceBody: false,
      });
    }
  });

  test('profile subpanels keep the Profile tab selected', () => {
    for (const family of [
      'screens-profile-friends-tab',
      'screens-profile-dashboard',
      'profile-match-leaderboard',
    ]) {
      expect(storyRoute(`${family}--empty`)).toEqual({
        pathname: '/profile',
        tab: true,
        spaceBody: false,
      });
    }
  });

  test('a story can choose the shell title for its game', () => {
    const route = {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle: 'Chess',
    } as const;
    expect(
      storyRoute('screens-game-home-how-to-play--game-1-first-lesson', route)
    ).toEqual(route);
  });
});

test('game setup, history and puzzle stories retain the space shell', () => {
  for (const family of [
    'screens-history-home',
    'screens-history-tournaments',
    'screens-history-practice',
    'screens-puzzles-sprint',
    'screens-game-sessions-setup-details',
    'screens-game-sessions-play-bots',
    'screens-matchmaking-live-match',
    'screens-game-home-lessons',
    'screens-puzzles-stage-line',
    'screens-puzzles-setup',
    'screens-puzzles-stats-log',
    'screens-puzzles-stats-trend',
  ]) {
    expect(storyRoute(`${family}--default`)).toMatchObject({
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
    });
  }
});
