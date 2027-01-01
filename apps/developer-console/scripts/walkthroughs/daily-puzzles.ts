import { openSignInOptions } from '@product/app-shell-harness/anonymous-gestures';
import { openTab } from '@product/app-shell-harness/journey-gestures';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { grantAccess, selectAccount } from './actions/account-actions';
import { open } from './actions/people';

async function enterDailyPuzzles(a: Player) {
  await a.hit(H.spacesGamesTab, 'browse-mode-puzzle');
  await a.see('daily-puzzles-entry', 'Daily Puzzles');
  await a.hit('daily-puzzles-entry');
  await a.attribute('daily-puzzles-today', 'aria-selected', 'true');
  await a.absent('daily-puzzle-archive-numberlink');
}

async function signInAndReturn(d: Director) {
  const a = d.actor('A');
  await d.step(
    ['signed-in', 'Daily Puzzles', 'A'],
    'Return to Spaces, sign in and reopen Daily Puzzles',
    'Today is still the first view for a signed-in player',
    async () => {
      await a.hit(H.navBack);
      await openSignInOptions(a.ui);
      await selectAccount(a, H.authMethodGoogle, a.email);
      await grantAccess(a, d.stack.web);
      await openTab(a.ui, H.tabSpaces);
      await enterDailyPuzzles(a);
      await a.see('daily-puzzle-today-numberlink', 'Not played yet');
    }
  );
}

async function practiceEarlierDay(d: Director) {
  const a = d.actor('A');
  await d.step(
    ['earlier', 'Daily Puzzle Archive', 'A'],
    'Open Archive and choose Numberlink',
    'The newest day is first and every day can still be played',
    async () => {
      await a.hit('daily-puzzles-archive');
      await a.attribute('daily-puzzles-archive', 'aria-selected', 'true');
      await a.absent('daily-puzzle-today-numberlink');
      await a.hit('daily-puzzle-archive-numberlink');
      await a.see('daily-puzzle-archive-screen', 'Not played yet');
    }
  );
  await d.step(
    ['practice', 'Numberlink', 'A'],
    'Open yesterday’s Numberlink puzzle',
    'The previous day opens on the board for practice',
    async () => {
      await a
        .loc('daily-puzzle-archive-screen')
        .filter({ visible: true })
        .getByTestId(/^daily-puzzle-day-\d+$/)
        .nth(1)
        .click();
      await a.see('numberlink-board');
    }
  );
}

async function today(d: Director) {
  await open(d);
  const a = d.actor('A');
  await d.step(
    ['today', 'Daily Puzzles', 'A'],
    'Open Games, choose Puzzles and select Daily Puzzles',
    'Guests see one puzzle per game and start with no days in a row',
    async () => {
      await enterDailyPuzzles(a);
      await a.see('daily-puzzles-streak', '0');
      for (const game of ['chess', 'numberlink', 'sokoban', 'word-tiles']) {
        await a.see(`daily-puzzle-today-${game}`, 'Not played yet');
      }
    }
  );
  await signInAndReturn(d);
  await practiceEarlierDay(d);
  await d.step(
    ['play', 'Numberlink', 'A'],
    'Leave practice, return to Today and open Numberlink',
    'Closing the space returns to the archive. Today opens a different puzzle',
    async () => {
      const attempt = a.loc('content-attempt').filter({ visible: true });
      const previous = await attempt.getAttribute('data-sourceid');
      await a.hit(H.spaceClose);
      await a.see('daily-puzzle-archive-screen');
      await a.hit(
        H.navBack,
        'daily-puzzles-today',
        'daily-puzzle-today-numberlink'
      );
      await a.see('numberlink-board');
      await a.verify('Today has its own puzzle', async () => {
        const current = await attempt.getAttribute('data-sourceid');
        if (!previous || !current || previous === current)
          throw new Error('Expected a different puzzle for today');
        return 'Different puzzle';
      });
    }
  );
}

export const dailyPuzzles: Plan[] = [
  {
    spec: journey({
      id: 'daily-puzzle',
      title: 'Find and open the puzzle of the day',
      description:
        'Find today’s puzzles, try yesterday’s Numberlink board and return to play today’s.',
      roles: ['Solver'],
      features: ['games', 'puzzles', 'numberlink'],
      routes: [
        ...spaceRoutes,
        '/more/account',
        '/daily',
        '/daily/:gameId',
        '/daily/:gameId/:number',
      ],
      states: ['today', 'signed in', 'earlier days', 'practice', 'playing'],
      sources: ['puzzles/daily-puzzle'],
    }),
    perform: today,
  },
];
